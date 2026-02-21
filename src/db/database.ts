import Database, { type Database as DatabaseType } from "better-sqlite3";
import path from "path";
import fs from "fs";

const DATA_DIR = path.join(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, "resumes.db");

const db: DatabaseType = new Database(DB_PATH);

// Enable WAL mode for better concurrent read performance
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT,
    slug TEXT UNIQUE NOT NULL,
    resume_text TEXT NOT NULL,
    resume_parsed TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_users_slug ON users(slug);
`);

export interface UserRecord {
  id: string;
  name: string;
  email: string | null;
  slug: string;
  resume_text: string;
  resume_parsed: string;
  created_at: string;
  updated_at: string;
}

export interface ParsedResume {
  name: string;
  email: string | null;
  phone: string | null;
  summary: string;
  skills: string[];
  experience: Array<{
    title: string;
    company: string;
    duration: string;
    description: string;
  }>;
  education: Array<{
    degree: string;
    institution: string;
    year: string;
  }>;
  certifications: string[];
  languages: string[];
  raw_text: string;
}

export function insertUser(
  id: string,
  name: string,
  email: string | null,
  slug: string,
  resumeText: string,
  resumeParsed: ParsedResume
): void {
  const stmt = db.prepare(`
    INSERT INTO users (id, name, email, slug, resume_text, resume_parsed)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, name, email, slug, resumeText, JSON.stringify(resumeParsed));
}

export function getUserBySlug(slug: string): UserRecord | undefined {
  const stmt = db.prepare("SELECT * FROM users WHERE slug = ?");
  return stmt.get(slug) as UserRecord | undefined;
}

export function getUserById(id: string): UserRecord | undefined {
  const stmt = db.prepare("SELECT * FROM users WHERE id = ?");
  return stmt.get(id) as UserRecord | undefined;
}

export function getAllUsers(): UserRecord[] {
  const stmt = db.prepare("SELECT id, name, slug, created_at FROM users");
  return stmt.all() as UserRecord[];
}

export function deleteUser(id: string): void {
  const stmt = db.prepare("DELETE FROM users WHERE id = ?");
  stmt.run(id);
}

export function slugExists(slug: string): boolean {
  const stmt = db.prepare("SELECT 1 FROM users WHERE slug = ?");
  return stmt.get(slug) !== undefined;
}

export default db;
