import { Router, Request, Response } from "express";
import { handleMcpRequest } from "../mcp/handler.js";

const router = Router();

/**
 * MCP endpoint for each user's resume server.
 * Supports POST (JSON-RPC), GET (SSE), DELETE (session close).
 *
 * Route: /mcp/:slug
 */
router.all("/:slug", async (req: Request, res: Response): Promise<void> => {
  const slug = req.params.slug as string;

  try {
    await handleMcpRequest(slug, req, res);
  } catch (err: unknown) {
    console.error(`MCP error for slug=${slug}:`, err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal MCP server error" });
    }
  }
});

export default router;
