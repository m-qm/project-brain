import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import type { ValidationIssue, ValidationResult } from "./types.js";
import { INBOX_PREFIX, listBrainFiles, readBrainFile } from "./brain-files.js";

/**
 * Provenance format for facts in `brain/facts/`.
 *
 * A fact is one markdown bullet (the sentence an agent may repeat) followed by
 * indented `key: value` metadata lines. The bullet stays a normal bullet, so
 * `buildClaimsIndex`, `brief`, `eval` and the MCP tools keep reading it; the
 * metadata lines are not bullets, so the claims parser ignores them.
 *
 * Two tiers share the format (see FACT-FORMAT.md):
 *
 * - `confidence: confirmed` with a source the validator can read is **verified**:
 *   the agent checked it against the repo and wrote it without asking anyone.
 * - `confidence: confirm` is **pending**: the quote cannot be checked, so the
 *   fact names its `owner`, carries `[CONFIRM]` and waits in `brain/_inbox/`.
 *
 * Spec: FACT-FORMAT.md
 */

export const FACT_CATEGORIES = [
  "identity",
  "product",
  "offer",
  "pricing",
  "client",
  "process",
  "policy",
  "voice",
] as const;

export type FactCategory = (typeof FACT_CATEGORIES)[number];

export type FactConfidence = "confirmed" | "confirm";
export type FactStatus = "active" | "superseded" | "retired";

export type FactRecord = {
  /** One sentence an agent may repeat. */
  statement: string;
  id: string;
  /** ISO date `YYYY-MM-DD`. */
  date: string;
  category: FactCategory;
  confidence: FactConfidence;
  status: FactStatus;
  /**
   * Where the statement came from: a repo path (`brain/...`, `docs/...`, or code such as
   * `packages/core/src/ask.ts`; optional `#anchor`) or a `scheme:value` ref.
   */
  source: string;
  /** Verbatim words from the source that support the statement. */
  quote: string;
  /** Person who confirms or approved it. Required whenever the quote cannot be checked. */
  owner?: string;
  /** Id of the fact this one replaces. */
  supersedes?: string;
  /** ISO date the fact was retired (`/olvida`). */
  retiredOn?: string;
  /** Nearest markdown heading above the bullet. */
  section: string;
  /** Repo-relative path of the file holding the record. */
  path: string;
  /** 1-based line of the statement bullet. */
  line: number;
};

export type FactFormatReport = {
  ok: boolean;
  issues: ValidationIssue[];
  records: FactRecord[];
  /** Records waiting in `brain/_inbox/` for a person to approve them. */
  pending: FactRecord[];
  /** Bullets in `brain/facts/` with no provenance block (pre-format facts). */
  legacyBullets: number;
};

const ID_RE = /^F-\d{4,6}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const BULLET_RE = /^(\*|-)\s+(.*)$/;
const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const META_RE = /^\s{2,}([a-z][a-z0-9_]*)\s*:\s*(.*)$/;
const CONFIRM_RE = /\[(?:CONFIRM|CONFIRMAR)\]/i;
const SOURCE_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\S+$/;
/** Directories that are never a source: build output, installed packages, git internals. */
const SOURCE_DENY = new Set(["node_modules", ".git", ".next", "dist", ".turbo"]);
const SINGLE_FILE_RE = /^(?:\.[A-Za-z0-9_.-]+|[A-Za-z0-9_-]+\.[A-Za-z0-9]+)$/;

const REQUIRED_KEYS = ["id", "date", "category", "confidence", "status", "source", "quote"] as const;
const KNOWN_KEYS = new Set<string>([...REQUIRED_KEYS, "supersedes", "retired_on", "owner"]);

const MAX_STATEMENT_CHARS = 400;
const MIN_QUOTE_CHARS = 6;
const MAX_QUOTE_CHARS = 400;
const MAX_OWNER_CHARS = 80;

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function isRealDate(value: string): boolean {
  const match = value.match(DATE_RE);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return (
    date.getUTCFullYear() === Number(y) &&
    date.getUTCMonth() === Number(m) - 1 &&
    date.getUTCDate() === Number(d)
  );
}

/**
 * A path the validator may read as a source: `brain/...`, `docs/...`, or a file in this repo such
 * as `packages/core/src/ask.ts` or `package.json`. Relative, no `..`, never build output.
 */
export function isRepoSourcePath(value: string): boolean {
  if (!value || /\s/.test(value)) return false;
  if (value.startsWith("/") || /^[a-zA-Z]:/.test(value)) return false;
  const segments = value.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return false;
  if (segments.some((segment) => SOURCE_DENY.has(segment))) return false;
  if (segments.length === 1) return SINGLE_FILE_RE.test(segments[0]);
  return true;
}

/** Split a source into a repo-relative path (without `#anchor`) and the anchor. */
export function splitFactSource(source: string): { path: string | null; anchor: string | null } {
  const [head, ...rest] = source.split("#");
  const anchor = rest.length > 0 ? rest.join("#") : null;
  if (!isRepoSourcePath(head)) return { path: null, anchor };
  return { path: head, anchor };
}

/**
 * Parse fact records out of one markdown file. Plain bullets with no metadata
 * block are not records: they are counted as legacy facts.
 */
export function parseFactRecordsFromMarkdown(
  path: string,
  text: string,
): { records: FactRecord[]; legacyBullets: number } {
  const lines = text.split(/\r?\n/);
  const records: FactRecord[] = [];
  let legacyBullets = 0;
  let section = "";

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const heading = raw.match(HEADING_RE);
    if (heading) {
      section = heading[2].trim();
      continue;
    }

    const bullet = raw.match(BULLET_RE);
    if (!bullet) continue;
    const statement = bullet[2].trim();
    if (!statement) continue;
    const statementLine = i + 1;

    // Collect the metadata block that follows the bullet (blank lines allowed).
    const meta: Record<string, string> = {};
    const duplicates: string[] = [];
    let cursor = i + 1;
    let sawMeta = false;
    while (cursor < lines.length) {
      if (lines[cursor].trim() === "") {
        cursor++;
        continue;
      }
      const candidate = lines[cursor].match(META_RE);
      if (!candidate) break;
      sawMeta = true;
      const key = candidate[1];
      if (key in meta) duplicates.push(key);
      meta[key] = candidate[2].trim();
      cursor++;
    }

    if (!sawMeta) {
      legacyBullets++;
      continue;
    }

    i = cursor - 1;

    const quoteRaw = meta.quote ?? "";
    // Quotes in the source are written as \" so the line stays one `key: value`.
    const quote = (
      quoteRaw.length >= 2 && quoteRaw.startsWith('"') && quoteRaw.endsWith('"')
        ? quoteRaw.slice(1, -1)
        : quoteRaw
    ).replace(/\\"/g, '"');

    const record: FactRecord = {
      statement,
      id: meta.id ?? "",
      date: meta.date ?? "",
      category: (meta.category ?? "") as FactCategory,
      confidence: (meta.confidence ?? "") as FactConfidence,
      status: (meta.status ?? "") as FactStatus,
      source: meta.source ?? "",
      quote,
      section,
      path,
      line: statementLine,
    };
    if (meta.owner !== undefined) record.owner = meta.owner;
    if (meta.supersedes) record.supersedes = meta.supersedes;
    if (meta.retired_on) record.retiredOn = meta.retired_on;

    // Keep the raw keys around for key-level validation without widening the
    // public record type.
    Object.defineProperty(record, "__meta", { value: meta, enumerable: false });
    if (duplicates.length > 0) {
      Object.defineProperty(record, "__duplicates", { value: duplicates, enumerable: false });
    }
    records.push(record);
  }

  return { records, legacyBullets };
}

/** Render one record as a markdown block, in the canonical key order. */
export function renderFactRecord(record: FactRecord): string {
  const quote = record.quote.replace(/"/g, '\\"');
  const lines = [
    `- ${record.statement}`,
    "",
    `  id: ${record.id}`,
    `  date: ${record.date}`,
    `  category: ${record.category}`,
    `  confidence: ${record.confidence}`,
    `  status: ${record.status}`,
    `  source: ${record.source}`,
    `  quote: "${quote}"`,
  ];
  if (record.owner) lines.push(`  owner: ${record.owner}`);
  if (record.supersedes) lines.push(`  supersedes: ${record.supersedes}`);
  if (record.retiredOn) lines.push(`  retired_on: ${record.retiredOn}`);
  return `${lines.join("\n")}\n`;
}

/**
 * Drop `key: value` metadata lines. A record lives in the file it cites, so the
 * quote check must not be satisfied by the record's own metadata.
 */
export function stripFactMetadata(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !META_RE.test(line))
    .join("\n");
}

/**
 * Text of a source file, with fact metadata removed, or `null` when the file is not there.
 * Exported so the capture command checks a quote exactly the way the validator does.
 */
export async function readFactSourceText(dir: string, source: string): Promise<string | null> {
  const { path } = splitFactSource(source);
  if (!path) return null;
  if (isAbsolute(path) || path.includes("..")) return null;
  try {
    const text = await readFile(resolve(dir, path), "utf8");
    // Only a facts file can hold the record that cites it, so only there do the metadata lines
    // have to be dropped. In code and docs a line like `  boost: 1.3` is real content.
    const factsFile = path.startsWith("brain/facts/") || path.startsWith(INBOX_PREFIX);
    return factsFile ? stripFactMetadata(text) : text;
  } catch {
    return null;
  }
}

/** True when `quote` appears in the file the source names. What tier 1 means. */
export async function quoteIsInSource(dir: string, source: string, quote: string): Promise<boolean> {
  const text = await readFactSourceText(dir, source);
  if (text === null) return false;
  const needle = normalize(quote);
  if (needle.length < MIN_QUOTE_CHARS) return false;
  return normalize(text).includes(needle);
}

function checkRecord(
  record: FactRecord,
  today: string,
  sources: Map<string, string | null>,
  opts: { inbox?: boolean } = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const at = `${record.path}:${record.line}`;
  const push = (level: "error" | "warn", message: string) => issues.push({ level, message: `${at} ${message}` });

  const meta = (record as unknown as { __meta: Record<string, string> }).__meta ?? {};
  const duplicates = (record as unknown as { __duplicates?: string[] }).__duplicates ?? [];

  for (const key of REQUIRED_KEYS) {
    if (!(key in meta)) push("error", `fact ${record.id || "(no id)"} is missing required field \`${key}\`.`);
  }
  for (const key of Object.keys(meta)) {
    if (!KNOWN_KEYS.has(key)) push("error", `fact ${record.id || "(no id)"} has unknown field \`${key}\` (typo?).`);
  }
  for (const key of duplicates) push("error", `fact ${record.id || "(no id)"} repeats field \`${key}\`.`);

  if (!record.statement) push("error", "fact has an empty statement.");
  if (record.statement.length > MAX_STATEMENT_CHARS) {
    push("error", `statement is ${record.statement.length} chars; keep it under ${MAX_STATEMENT_CHARS}.`);
  }
  if (/^\s*\[(?:CONFIRM|CONFIRMAR)\]\s*$/i.test(record.statement)) {
    push("error", "statement is only a [CONFIRM] marker; say what is unconfirmed.");
  }

  if (!ID_RE.test(record.id)) push("error", `id \`${record.id}\` must look like F-0001.`);

  if (!isRealDate(record.date)) {
    push("error", `date \`${record.date}\` must be a real calendar date as YYYY-MM-DD.`);
  } else if (record.date > today) {
    push("error", `date \`${record.date}\` is in the future (today is ${today}).`);
  }

  if (!(FACT_CATEGORIES as readonly string[]).includes(record.category)) {
    push("error", `category \`${record.category}\` must be one of: ${FACT_CATEGORIES.join(", ")}.`);
  }

  if (record.confidence !== "confirmed" && record.confidence !== "confirm") {
    push("error", "confidence must be `confirmed` or `confirm`.");
  } else {
    const marked = CONFIRM_RE.test(record.statement);
    if (record.confidence === "confirm" && !marked) {
      push("error", "confidence is `confirm`, so the statement must carry a [CONFIRM] marker.");
    }
    if (record.confidence === "confirmed" && marked) {
      push("error", "statement carries [CONFIRM] but confidence is `confirmed`.");
    }
  }

  if (record.status !== "active" && record.status !== "superseded" && record.status !== "retired") {
    push("error", "status must be `active`, `superseded` or `retired`.");
  }
  if (record.status === "retired") {
    if (!record.retiredOn) {
      push("error", "a retired fact needs `retired_on: YYYY-MM-DD`.");
    } else if (!isRealDate(record.retiredOn)) {
      push("error", `retired_on \`${record.retiredOn}\` must be a real calendar date as YYYY-MM-DD.`);
    } else if (isRealDate(record.date) && record.retiredOn < record.date) {
      push("error", "retired_on is before date.");
    }
  } else if (record.retiredOn) {
    push("error", "`retired_on` is only allowed when status is `retired`.");
  }

  const sourcePath = splitFactSource(record.source).path;
  if (!record.source) {
    push("error", "source is required (a repo path or a scheme like `telegram:...`).");
  } else if (!sourcePath && !SOURCE_SCHEME_RE.test(record.source)) {
    push(
      "error",
      `source \`${record.source}\` must be a repo path (\`brain/facts/project.md\`, \`packages/core/src/ask.ts\`) or a scheme:value ref.`,
    );
  }

  if (record.owner !== undefined) {
    if (!record.owner.trim()) {
      push("error", "owner is empty; name the person who confirms or approved the fact.");
    } else if (record.owner.length > MAX_OWNER_CHARS) {
      push("error", `owner is ${record.owner.length} chars; keep it under ${MAX_OWNER_CHARS}.`);
    }
  }
  // A person is named whenever the validator cannot settle the fact on its own:
  // pending facts always, and approved facts whose source is not a file it can read.
  if (record.confidence === "confirm" && !record.owner) {
    push("error", "a fact waiting for a person names its `owner` (who confirms it).");
  }
  if (record.confidence === "confirmed" && !sourcePath && !record.owner) {
    push("error", "this source is not a file the validator can read, so a confirmed fact names its `owner`.");
  }

  if (!record.quote) {
    push("error", "quote is required: the words that support the statement.");
  } else if (record.quote.length < MIN_QUOTE_CHARS) {
    push("error", `quote is too short to verify (min ${MIN_QUOTE_CHARS} chars).`);
  } else if (record.quote.length > MAX_QUOTE_CHARS) {
    push("error", `quote is ${record.quote.length} chars; keep the cited fragment under ${MAX_QUOTE_CHARS}.`);
  } else if (sourcePath) {
    const text = sources.get(sourcePath);
    const isBrainPath = sourcePath.startsWith("brain/") || sourcePath.startsWith("docs/");
    if (text === null || text === undefined) {
      if (record.confidence === "confirmed" && !isBrainPath) {
        push(
          "error",
          `source file \`${sourcePath}\` does not exist, so a confirmed fact cannot be checked against it.`,
        );
      } else {
        push("warn", `source file \`${sourcePath}\` not found; quote could not be checked.`);
      }
    } else if (!normalize(text).includes(normalize(record.quote))) {
      push("error", `quote not found in ${sourcePath}: "${record.quote}".`);
    }
  }

  if (opts.inbox) {
    if (record.confidence !== "confirm") {
      push(
        "error",
        "an inbox fact waits for approval: keep `confidence: confirm` with the [CONFIRM] marker, or move it to brain/facts/ once a person approves it.",
      );
    }
    if (record.status !== "active") {
      push("error", "an inbox fact must be `active`; supersede or retire it once it lives in brain/facts/.");
    }
    if (record.supersedes) {
      push("error", "an inbox fact cannot supersede a fact; do that when it is promoted into brain/facts/.");
    }
  }

  return issues;
}

/**
 * Validate the provenance format across every markdown file in `brain/facts/`, and the pending
 * records in `brain/_inbox/`. Legacy bullets (no metadata block) are counted, not failed.
 */
export async function validateFactFormatInDir(
  dir: string,
  opts: { today?: string } = {},
): Promise<FactFormatReport> {
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const files = (await listBrainFiles(dir)).filter((p) => p.startsWith("brain/facts/"));
  const inboxFiles = (await listBrainFiles(dir)).filter(
    (p) => p.startsWith(INBOX_PREFIX) && !p.endsWith("/README.md"),
  );
  const issues: ValidationIssue[] = [];
  const records: FactRecord[] = [];
  const pending: FactRecord[] = [];
  let legacyBullets = 0;

  for (const path of files) {
    const text = await readBrainFile(dir, path);
    const parsed = parseFactRecordsFromMarkdown(path, text);
    records.push(...parsed.records);
    legacyBullets += parsed.legacyBullets;
  }

  for (const path of inboxFiles) {
    const text = await readBrainFile(dir, path);
    pending.push(...parseFactRecordsFromMarkdown(path, text).records);
  }

  const byId = new Map<string, FactRecord>();
  for (const record of [...records, ...pending]) {
    if (!record.id) continue;
    const existing = byId.get(record.id);
    if (existing) {
      issues.push({
        level: "error",
        message: `${record.path}:${record.line} id \`${record.id}\` is already used at ${existing.path}:${existing.line}.`,
      });
      continue;
    }
    byId.set(record.id, record);
  }

  const sources = new Map<string, string | null>();
  for (const record of [...records, ...pending]) {
    const sourcePath = splitFactSource(record.source).path;
    if (!sourcePath || sources.has(sourcePath)) continue;
    sources.set(sourcePath, await readFactSourceText(dir, sourcePath));
  }

  for (const record of records) {
    issues.push(...checkRecord(record, today, sources));
  }
  for (const record of pending) {
    issues.push(...checkRecord(record, today, sources, { inbox: true }));
  }

  const supersededBy = new Map<string, FactRecord>();
  for (const record of records) {
    if (!record.supersedes) continue;
    const at = `${record.path}:${record.line}`;
    if (record.supersedes === record.id) {
      issues.push({ level: "error", message: `${at} fact \`${record.id}\` cannot supersede itself.` });
      continue;
    }
    const target = byId.get(record.supersedes);
    if (!target) {
      issues.push({
        level: "error",
        message: `${at} supersedes \`${record.supersedes}\`, which is not a fact in brain/facts/.`,
      });
      continue;
    }
    if (target.status !== "superseded") {
      issues.push({
        level: "error",
        message: `${at} supersedes \`${target.id}\`, but ${target.path}:${target.line} is \`${target.status}\`; set it to \`superseded\`.`,
      });
    }
    if (supersededBy.has(target.id)) {
      const other = supersededBy.get(target.id)!;
      issues.push({
        level: "error",
        message: `${at} and ${other.path}:${other.line} both supersede \`${target.id}\`.`,
      });
    }
    supersededBy.set(target.id, record);
    if (record.status !== "active") {
      issues.push({ level: "error", message: `${at} supersedes another fact, so it must be \`active\`.` });
    }
  }

  for (const record of records) {
    if (record.status === "superseded" && !supersededBy.has(record.id)) {
      issues.push({
        level: "warn",
        message: `${record.path}:${record.line} fact \`${record.id}\` is superseded but no fact points at it with \`supersedes\`.`,
      });
    }
  }

  if (records.length > 0 && legacyBullets > 0) {
    issues.push({
      level: "warn",
      message: `${legacyBullets} fact bullet(s) in brain/facts/ have no provenance block yet (legacy format). See FACT-FORMAT.md.`,
    });
  }

  const ok = !issues.some((issue) => issue.level === "error");
  return { ok, issues, records, pending, legacyBullets };
}

/** Convenience wrapper matching the shape the CLI prints for `brain validate`. */
export async function validateFactFormat(
  dir: string,
  opts: { today?: string } = {},
): Promise<ValidationResult & { records: FactRecord[]; pending: FactRecord[] }> {
  const report = await validateFactFormatInDir(dir, opts);
  return { ok: report.ok, issues: report.issues, records: report.records, pending: report.pending };
}
