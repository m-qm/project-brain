import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ValidationIssue, ValidationResult } from "./types.js";
import { REQUIRED_ON_DISK } from "./disk.js";
import { buildClaimsIndex } from "./claims.js";
import { validateFactFormatInDir } from "./fact-format.js";
import { listBrainFiles } from "./brain-files.js";
import { isInboxPath } from "./brain-files.js";

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Text a scaffold leaves behind for the owner to replace. */
const PLACEHOLDER_UPPER = /\b(TODO|TBD)\b/;
const PLACEHOLDER =
  /\(edit me\)|\(fill in\)|\(What pain does|\(Main components and boundaries|\(Tests, metrics, or review gates|\(none yet|Describe what this project does|lorem ipsum|\{\{[^}]*\}\}/i;

/** Sample data that must never reach an agent as ground truth. */
const EXAMPLE_DATA =
  /Example Domain|documentation examples without needing permission|\bexample\.(com|org|net)\b/i;

const SKIP_FOR_CONTENT = new Set([
  "brain/AGENTS.md",
  "brain/facts/README.md",
  "brain/stories/TEMPLATE.md",
]);

function stripCode(line: string): string {
  return line.replace(/`[^`]*`/g, "");
}

function section(text: string, heading: string): string[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${heading}\\s*$`, "i").test(l));
  if (start < 0) return [];
  const out: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(l)) break;
    out.push(l);
  }
  return out;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** "Example Domain: Example Domain." or "Acme. Acme" repeat the same phrase. */
export function missionProblem(mission: string, projectName: string): string | null {
  const text = mission.trim();
  if (!text) return "Mission is empty.";
  const n = norm(text);
  if (n.split(" ").filter(Boolean).length < 3) {
    return "Mission is too short to tell an agent what the business does (3 words minimum).";
  }
  if (n === norm(projectName)) return "Mission only repeats the project name.";
  const parts = text
    .split(/[:.|\u2013\u2014]|\s-\s/)
    .map(norm)
    .filter(Boolean);
  if (new Set(parts).size < parts.length) return "Mission repeats the same phrase twice.";
  return null;
}

export async function validateBrainDir(dir: string): Promise<ValidationResult> {
  const issues: ValidationIssue[] = [];

  for (const rel of REQUIRED_ON_DISK) {
    if (!(await exists(join(dir, rel)))) {
      issues.push({ level: "error", message: `Missing required file: ${rel}` });
    }
  }

  if (issues.some((i) => i.level === "error")) {
    return { ok: false, issues, status: "failed", openQuestions: 0 };
  }

  let files: string[] = [];
  try {
    files = await listBrainFiles(dir);
  } catch {
    issues.push({ level: "warn", message: "Could not list files under brain/." });
  }

  let openQuestions = 0;
  for (const rel of files) {
    // `brain/_inbox/` holds candidates nobody approved: not truth, and its [CONFIRM] markers are
    // reported as pending below instead of as open questions.
    if (SKIP_FOR_CONTENT.has(rel) || isInboxPath(rel)) continue;
    const text = await readFile(join(dir, rel), "utf8");
    const lines = text.split(/\r?\n/);
    const isQuestions = rel === "brain/open-questions.md";

    let fenced = false;
    lines.forEach((raw, i) => {
      if (/^\s*(```|~~~)/.test(raw)) {
        fenced = !fenced;
        return;
      }
      if (fenced) return;
      const line = stripCode(raw);
      const at = `${rel}:${i + 1}`;
      if (!isQuestions && (PLACEHOLDER.test(line) || PLACEHOLDER_UPPER.test(line))) {
        issues.push({ level: "error", message: `Placeholder left in ${at}: "${raw.trim().slice(0, 80)}"` });
      }
      if (isQuestions && /\(edit me\)|\(fill in\)|\{\{[^}]*\}\}/i.test(line)) {
        issues.push({ level: "error", message: `Placeholder left in ${at}: "${raw.trim().slice(0, 80)}"` });
      }
      if (rel.startsWith("brain/facts/") && EXAMPLE_DATA.test(line)) {
        issues.push({
          level: "error",
          message: `Sample data in ${at}: "${raw.trim().slice(0, 80)}". Replace it with the real business.`,
        });
      }
      if (line.includes("[CONFIRM]")) {
        if (isQuestions) {
          if (/^\s*[*-]\s/.test(line)) {
            if (/\[CONFIRM\]\s*$/.test(line)) {
              issues.push({ level: "warn", message: `Empty [CONFIRM] at ${at}.` });
            } else {
              openQuestions += 1;
            }
          }
        } else {
          openQuestions += (line.match(/\[CONFIRM\]/g) ?? []).length;
        }
      }
    });
  }

  const factsPath = join(dir, "brain/facts/project.md");
  const facts = await readFile(factsPath, "utf8");
  const title = (facts.match(/^#\s+Project facts\s*[\u2014-]\s*(.+)$/m)?.[1] ?? "").trim();
  const mission = section(facts, "Mission").join(" ").replace(/\s+/g, " ").trim();
  const missionIssue = missionProblem(mission, title);
  if (missionIssue) {
    issues.push({ level: "error", message: `brain/facts/project.md: ${missionIssue}` });
  }

  const bullets = section(facts, "Ground truth")
    .map((l) => l.match(/^\s*[*-]\s+(.*\S)\s*$/)?.[1])
    .filter((b): b is string => Boolean(b));
  if (bullets.length === 0) {
    issues.push({ level: "error", message: "brain/facts/project.md: Ground truth has no facts." });
  }
  const seen = new Set<string>();
  for (const b of bullets) {
    const k = norm(b);
    if (seen.has(k)) {
      issues.push({ level: "error", message: `brain/facts/project.md: duplicate fact "${b.slice(0, 60)}".` });
    }
    seen.add(k);
  }

  try {
    const claims = await buildClaimsIndex(dir);
    if (claims.length === 0) {
      issues.push({ level: "warn", message: "No claims parsed from brain/facts/. Check bullet lists." });
    }
  } catch {
    issues.push({ level: "warn", message: "Could not build claims index." });
  }

  try {
    const factFormat = await validateFactFormatInDir(dir);
    issues.push(...factFormat.issues);
    if (factFormat.pending.length > 0) {
      const n = factFormat.pending.length;
      issues.push({
        level: "warn",
        message: `${n} fact${n === 1 ? "" : "s"} wait in brain/_inbox/ for approval. Run \`brain inbox\` to read them and \`brain promote <id>\` to accept one.`,
      });
    }
  } catch {
    issues.push({ level: "warn", message: "Could not check fact provenance blocks." });
  }

  const hasError = issues.some((i) => i.level === "error");
  const status = hasError ? "failed" : openQuestions > 0 ? "draft" : "ready";
  if (status === "draft") {
    issues.push({
      level: "warn",
      message: `Draft: ${openQuestions} open question${openQuestions === 1 ? "" : "s"}. Answer each one (or remove it) before agents rely on this base.`,
    });
  }
  return { ok: status === "ready", issues, status, openQuestions };
}
