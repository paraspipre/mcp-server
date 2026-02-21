import { PDFParse } from "pdf-parse";
import type { ParsedResume } from "../db/database.js";

/**
 * Extract text from a PDF buffer.
 */
export async function extractTextFromPDF(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  const result = await parser.getText();
  return result.pages.map((p) => p.text).join("\n");
}

/**
 * Parse raw resume text into structured sections using heuristics.
 * This works without any LLM — purely regex/pattern-based extraction.
 */
export function parseResumeText(rawText: string): ParsedResume {
  const lines = rawText.split("\n").map((l) => l.trim()).filter(Boolean);

  const name = extractName(lines);
  const email = extractEmail(rawText);
  const phone = extractPhone(rawText);
  const summary = extractSummary(lines);
  const skills = extractSkills(lines);
  const experience = extractExperience(lines);
  const education = extractEducation(lines);
  const certifications = extractCertifications(lines);
  const languages = extractLanguages(lines);

  return {
    name,
    email,
    phone,
    summary,
    skills,
    experience,
    education,
    certifications,
    languages,
    raw_text: rawText,
  };
}

function extractName(lines: string[]): string {
  // The name is usually the first non-empty line that isn't an email/phone/url
  for (const line of lines.slice(0, 5)) {
    if (
      !line.includes("@") &&
      !line.match(/^\+?\d[\d\s\-()]{7,}/) &&
      !line.match(/^https?:\/\//) &&
      !line.match(/^(summary|objective|experience|education|skills)/i) &&
      line.length > 1 &&
      line.length < 60
    ) {
      return line;
    }
  }
  return "Unknown";
}

function extractEmail(text: string): string | null {
  const match = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
  return match ? match[0] : null;
}

function extractPhone(text: string): string | null {
  const match = text.match(/(\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  return match ? match[0] : null;
}

function extractSummary(lines: string[]): string {
  const sectionStart = findSectionIndex(lines, [
    "summary",
    "objective",
    "about",
    "profile",
    "about me",
    "professional summary",
  ]);

  if (sectionStart === -1) {
    // If no explicit summary section, take the first paragraph-like block after the name
    const paragraphLines: string[] = [];
    let started = false;
    for (let i = 1; i < Math.min(lines.length, 10); i++) {
      const line = lines[i];
      if (
        line.length > 40 &&
        !line.includes("@") &&
        !line.match(/^\+?\d/)
      ) {
        started = true;
        paragraphLines.push(line);
      } else if (started) {
        break;
      }
    }
    return paragraphLines.join(" ") || "No summary available.";
  }

  return extractSectionContent(lines, sectionStart, 5).join(" ");
}

function extractSkills(lines: string[]): string[] {
  const sectionStart = findSectionIndex(lines, [
    "skills",
    "technical skills",
    "core competencies",
    "technologies",
    "tools",
    "tech stack",
  ]);

  if (sectionStart === -1) return [];

  const content = extractSectionContent(lines, sectionStart, 15);
  const skills: string[] = [];

  for (const line of content) {
    // Split by common delimiters
    const parts = line.split(/[,|•·●■►▸▹–—-]+/).map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      // Remove labels like "Languages:" or "Frameworks:"
      const cleaned = part.replace(/^[^:]+:\s*/, "");
      const subParts = cleaned.split(/[,/]+/).map((s) => s.trim()).filter(Boolean);
      skills.push(...subParts);
    }
  }

  return [...new Set(skills.filter((s) => s.length > 1 && s.length < 50))];
}

function extractExperience(
  lines: string[]
): ParsedResume["experience"] {
  const sectionStart = findSectionIndex(lines, [
    "experience",
    "work experience",
    "professional experience",
    "employment",
    "work history",
  ]);

  if (sectionStart === -1) return [];

  const content = extractSectionContent(lines, sectionStart, 50);
  const experiences: ParsedResume["experience"] = [];
  let current: (typeof experiences)[0] | null = null;
  const descLines: string[] = [];

  const flushCurrent = () => {
    if (current) {
      current.description = descLines.join(" ").trim();
      experiences.push(current);
      descLines.length = 0;
    }
  };

  for (const line of content) {
    // Detect date patterns as experience boundaries
    const dateMatch = line.match(
      /(\d{4}|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\b).*?[-–—to].*?(\d{4}|present|current)/i
    );

    if (dateMatch || (line.length < 80 && line.match(/\bat\b|\|/i) && !line.startsWith("•"))) {
      flushCurrent();
      const parts = line.split(/[|@]|(\bat\b)/i).map((s) => s?.trim()).filter(Boolean);
      current = {
        title: parts[0] || line,
        company: parts.length > 1 ? parts[parts.length - 1] : "",
        duration: dateMatch ? dateMatch[0] : "",
        description: "",
      };
    } else if (current) {
      descLines.push(line.replace(/^[•·●■►▸▹–—-]\s*/, ""));
    }
  }
  flushCurrent();

  return experiences;
}

function extractEducation(
  lines: string[]
): ParsedResume["education"] {
  const sectionStart = findSectionIndex(lines, [
    "education",
    "academic",
    "qualifications",
  ]);

  if (sectionStart === -1) return [];

  const content = extractSectionContent(lines, sectionStart, 15);
  const educations: ParsedResume["education"] = [];

  for (const line of content) {
    const yearMatch = line.match(/\b(19|20)\d{2}\b/);
    if (yearMatch || line.match(/\b(bachelor|master|phd|mba|b\.?s\.?|m\.?s\.?|b\.?tech|m\.?tech|associate|diploma)\b/i)) {
      const parts = line.split(/[,|–—-]/).map((s) => s.trim());
      educations.push({
        degree: parts[0] || line,
        institution: parts.length > 1 ? parts[1] : "",
        year: yearMatch ? yearMatch[0] : "",
      });
    }
  }

  return educations;
}

function extractCertifications(lines: string[]): string[] {
  const sectionStart = findSectionIndex(lines, [
    "certifications",
    "certificates",
    "licenses",
    "credentials",
  ]);

  if (sectionStart === -1) return [];

  return extractSectionContent(lines, sectionStart, 10).map((l) =>
    l.replace(/^[•·●■►▸▹–—-]\s*/, "").trim()
  );
}

function extractLanguages(lines: string[]): string[] {
  const sectionStart = findSectionIndex(lines, [
    "languages",
    "language proficiency",
  ]);

  if (sectionStart === -1) return [];

  const content = extractSectionContent(lines, sectionStart, 5);
  const langs: string[] = [];
  for (const line of content) {
    const parts = line.split(/[,|•·●]+/).map((s) => s.trim()).filter(Boolean);
    langs.push(...parts);
  }
  return langs.filter((l) => l.length > 1 && l.length < 30);
}

// --- Helpers ---

const SECTION_HEADERS = [
  "summary", "objective", "about", "profile", "about me", "professional summary",
  "skills", "technical skills", "core competencies", "technologies", "tools", "tech stack",
  "experience", "work experience", "professional experience", "employment", "work history",
  "education", "academic", "qualifications",
  "certifications", "certificates", "licenses", "credentials",
  "projects", "publications", "awards", "honors",
  "languages", "language proficiency",
  "interests", "hobbies", "references",
];

function findSectionIndex(lines: string[], keywords: string[]): number {
  for (let i = 0; i < lines.length; i++) {
    const lower = lines[i].toLowerCase().replace(/[:\-_]/g, "").trim();
    if (keywords.some((k) => lower === k || lower.startsWith(k + " "))) {
      return i;
    }
  }
  return -1;
}

function extractSectionContent(
  lines: string[],
  startIndex: number,
  maxLines: number
): string[] {
  const content: string[] = [];
  for (let i = startIndex + 1; i < lines.length && content.length < maxLines; i++) {
    const lower = lines[i].toLowerCase().replace(/[:\-_]/g, "").trim();
    // Stop when we hit another section header
    if (SECTION_HEADERS.some((h) => lower === h || lower.startsWith(h + " "))) {
      break;
    }
    if (lines[i].length > 0) {
      content.push(lines[i]);
    }
  }
  return content;
}
