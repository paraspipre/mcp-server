import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import uploadRouter from "./routes/upload.js";
import mcpRouter from "./routes/mcpRoute.js";
import { getAllUsers } from "./db/database.js";
import { getActiveSessionCount } from "./mcp/handler.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = parseInt(process.env.PORT || "3000", 10);

// Middleware
app.use(cors());
app.use(express.json());

// Serve static frontend
app.use(express.static(path.join(__dirname, "public")));

// API routes
app.use("/api", uploadRouter);

// MCP server routes — one per user
app.use("/mcp", mcpRouter);

// Health / status endpoint
app.get("/api/status", (_req, res) => {
  const users = getAllUsers();
  res.json({
    status: "ok",
    total_users: users.length,
    active_mcp_sessions: getActiveSessionCount(),
  });
});

// List all registered servers
app.get("/api/servers", (_req, res) => {
  const users = getAllUsers();
  res.json(
    users.map((u) => ({
      name: u.name,
      slug: u.slug,
      mcp_url: `/mcp/${u.slug}`,
      created_at: u.created_at,
    }))
  );
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`\n  Resume MCP Server Builder`);
  console.log(`  ========================`);
  console.log(`  Web UI:     http://localhost:${PORT}`);
  console.log(`  Upload API: http://localhost:${PORT}/api/upload`);
  console.log(`  Status:     http://localhost:${PORT}/api/status`);
  console.log(`  MCP base:   http://localhost:${PORT}/mcp/<slug>\n`);
});
