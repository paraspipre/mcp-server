import { Router, Request, Response } from "express";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { insertUser, slugExists } from "../db/database.js";
import {
  extractTextFromPDF,
  parseResumeText,
} from "../services/resumeParser.js";

const router = Router();

// Configure multer for in-memory file storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (_req, file, cb) => {
    const allowed = [
      "application/pdf",
      "text/plain",
      "text/markdown",
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF and text files are supported"));
    }
  },
});

/**
 * Generate a URL-friendly slug from a name.
 */
function generateSlug(name: string): string {
  let slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  if (!slug || slug.length < 2) {
    slug = "user";
  }

  // Ensure uniqueness
  let finalSlug = slug;
  let counter = 1;
  while (slugExists(finalSlug)) {
    finalSlug = `${slug}-${counter}`;
    counter++;
  }

  return finalSlug;
}

/**
 * POST /api/upload
 * Upload a resume file and create an MCP server for the user.
 */
router.post(
  "/upload",
  upload.single("resume"),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "No file uploaded. Please upload a PDF or text resume." });
        return;
      }

      // Extract text from the uploaded file
      let rawText: string;

      if (req.file.mimetype === "application/pdf") {
        rawText = await extractTextFromPDF(req.file.buffer);
      } else {
        rawText = req.file.buffer.toString("utf-8");
      }

      if (!rawText.trim()) {
        res.status(400).json({ error: "Could not extract text from the uploaded file. Please ensure the file contains readable text." });
        return;
      }

      // Parse the resume text
      const parsed = parseResumeText(rawText);

      // Generate unique identifiers
      const id = uuidv4();
      const slug = generateSlug(parsed.name);

      // Store in database
      insertUser(id, parsed.name, parsed.email, slug, rawText, parsed);

      // Build the MCP server URL
      const host = req.get("host") || "localhost:3000";
      const protocol = req.protocol || "http";
      const mcpUrl = `${protocol}://${host}/mcp/${slug}`;

      // Return the MCP configuration
      res.status(201).json({
        success: true,
        user: {
          id,
          name: parsed.name,
          email: parsed.email,
          slug,
        },
        mcp_server: {
          url: mcpUrl,
          slug,
        },
        claude_desktop_config: {
          mcpServers: {
            [`resume-${slug}`]: {
              url: mcpUrl,
            },
          },
        },
        claude_code_command: `claude mcp add resume-${slug} ${mcpUrl}`,
        parsed_preview: {
          name: parsed.name,
          skills_count: parsed.skills.length,
          experience_count: parsed.experience.length,
          education_count: parsed.education.length,
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Upload failed";
      res.status(500).json({ error: message });
    }
  }
);

export default router;
