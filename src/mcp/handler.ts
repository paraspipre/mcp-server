import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getUserBySlug, ParsedResume } from "../db/database.js";
import type { Request, Response } from "express";

// Store active transports per MCP session
const activeSessions = new Map<string, StreamableHTTPServerTransport>();

/**
 * Create an McpServer configured with tools for a specific user's resume.
 */
function createResumeServer(slug: string, parsed: ParsedResume): McpServer {
  const server = new McpServer({
    name: `${parsed.name}'s Resume Server`,
    version: "1.0.0",
  });

  // Tool 1: Get full profile summary
  server.tool(
    "get_profile",
    "Get the full profile summary of this person including name, contact info, and overview",
    {},
    async () => {
      const profile = [
        `Name: ${parsed.name}`,
        parsed.email ? `Email: ${parsed.email}` : null,
        parsed.phone ? `Phone: ${parsed.phone}` : null,
        `\nSummary:\n${parsed.summary}`,
      ]
        .filter(Boolean)
        .join("\n");

      return { content: [{ type: "text" as const, text: profile }] };
    }
  );

  // Tool 2: Get skills
  server.tool(
    "get_skills",
    "Get the list of skills and technologies this person knows",
    {},
    async () => {
      if (parsed.skills.length === 0) {
        return {
          content: [{ type: "text" as const, text: "No skills listed in the resume." }],
        };
      }
      return {
        content: [
          {
            type: "text" as const,
            text: `Skills:\n${parsed.skills.map((s) => `• ${s}`).join("\n")}`,
          },
        ],
      };
    }
  );

  // Tool 3: Get work experience
  server.tool(
    "get_experience",
    "Get the work experience and employment history of this person",
    {},
    async () => {
      if (parsed.experience.length === 0) {
        return {
          content: [
            { type: "text" as const, text: "No work experience listed in the resume." },
          ],
        };
      }

      const expText = parsed.experience
        .map(
          (exp, i) =>
            `${i + 1}. ${exp.title}${exp.company ? ` at ${exp.company}` : ""}${exp.duration ? ` (${exp.duration})` : ""}\n   ${exp.description || "No description available."}`
        )
        .join("\n\n");

      return {
        content: [{ type: "text" as const, text: `Work Experience:\n\n${expText}` }],
      };
    }
  );

  // Tool 4: Get education
  server.tool(
    "get_education",
    "Get the education background and degrees of this person",
    {},
    async () => {
      if (parsed.education.length === 0) {
        return {
          content: [
            { type: "text" as const, text: "No education listed in the resume." },
          ],
        };
      }

      const eduText = parsed.education
        .map(
          (edu) =>
            `• ${edu.degree}${edu.institution ? ` — ${edu.institution}` : ""}${edu.year ? ` (${edu.year})` : ""}`
        )
        .join("\n");

      return {
        content: [{ type: "text" as const, text: `Education:\n${eduText}` }],
      };
    }
  );

  // Tool 5: Get certifications
  server.tool(
    "get_certifications",
    "Get the certifications and credentials this person holds",
    {},
    async () => {
      if (parsed.certifications.length === 0) {
        return {
          content: [
            { type: "text" as const, text: "No certifications listed in the resume." },
          ],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: `Certifications:\n${parsed.certifications.map((c) => `• ${c}`).join("\n")}`,
          },
        ],
      };
    }
  );

  // Tool 6: Search resume
  server.tool(
    "search_resume",
    "Search the full resume text for specific keywords or topics. Use this when you need to find specific information that might not be covered by other tools.",
    { query: z.string().describe("The keyword or phrase to search for in the resume") },
    async ({ query }) => {
      const lowerQuery = query.toLowerCase();
      const lines = parsed.raw_text.split("\n");
      const matches = lines.filter((line) =>
        line.toLowerCase().includes(lowerQuery)
      );

      if (matches.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No matches found for "${query}" in the resume.`,
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: `Found ${matches.length} match(es) for "${query}":\n\n${matches.join("\n")}`,
          },
        ],
      };
    }
  );

  // Tool 7: Get full resume
  server.tool(
    "get_full_resume",
    "Get the complete raw resume text. Use this when you need comprehensive information or when other tools don't have the answer.",
    {},
    async () => {
      return {
        content: [{ type: "text" as const, text: parsed.raw_text }],
      };
    }
  );

  return server;
}

/**
 * Handle MCP requests for a specific user slug.
 * Supports POST (JSON-RPC), GET (SSE stream), DELETE (session close).
 */
export async function handleMcpRequest(
  slug: string,
  req: Request,
  res: Response
): Promise<void> {
  const user = getUserBySlug(slug);
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  const parsed: ParsedResume = JSON.parse(user.resume_parsed);

  if (req.method === "POST") {
    // Check for existing session
    const sessionId = req.headers["mcp-session-id"] as string | undefined;

    if (sessionId && activeSessions.has(sessionId)) {
      const transport = activeSessions.get(sessionId)!;
      await transport.handleRequest(req, res, req.body);
      return;
    }

    // New session — create transport + server
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sid: string) => {
        activeSessions.set(sid, transport);
      },
    });

    transport.onclose = () => {
      if (transport.sessionId) {
        activeSessions.delete(transport.sessionId);
      }
    };

    const server = createResumeServer(slug, parsed);
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } else if (req.method === "GET") {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (!sessionId || !activeSessions.has(sessionId)) {
      res.status(400).json({ error: "Invalid or missing session ID. Send a POST first to initialize." });
      return;
    }
    const transport = activeSessions.get(sessionId)!;
    await transport.handleRequest(req, res);
  } else if (req.method === "DELETE") {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (!sessionId || !activeSessions.has(sessionId)) {
      res.status(400).json({ error: "Invalid or missing session ID." });
      return;
    }
    const transport = activeSessions.get(sessionId)!;
    await transport.handleRequest(req, res);
    activeSessions.delete(sessionId);
  } else {
    res.status(405).json({ error: "Method not allowed" });
  }
}

/**
 * Get count of active sessions (for monitoring).
 */
export function getActiveSessionCount(): number {
  return activeSessions.size;
}
