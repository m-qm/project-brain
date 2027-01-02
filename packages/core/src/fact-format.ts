import { readFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import type { ValidationIssue, ValidationResult } from "./types.js";
import { listBrainFiles, readBrainFile } from "./brain-files.js";

/**
 * Provenance format for facts in `brain/facts/`.
 *
 * A fact is one markdown bullet (the sentence an agent may repeat) followed by
 * indented `key: value` metadata lines. The bullet stays a normal bullet, so
 * `buildClaimsIndex`, `brief`, `eval` and the MCP tools keep reading it; the
 * metadata lines are not bullets, so the claims parser ignores them.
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
  /** Where the statement came from: `brain/...` path (optional `#anchor`) or `scheme:value`. */
  source: string;
  /** Verbatim words from the source that support the statement. */
  quote: string;
  /** Ids of the facts this one rests on (`depends_on`). */
  dependsOn?: string[];
  /** ISO date the fact was invalidated because a fact it depends on was revoked. */
  invalidatedOn?: string;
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
  /** Bullets in `brain/facts/` with no provenance block (pre-format facts). */
  legacyBullets: number;
  /** Ids an agent must not repeat: retired, invalidated, or resting on one of those. */
  blockedIds: string[];
};

const ID_RE = /^F-\d{4,6}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const BULLET_RE = /^(\*|-)\s+(.*)$/;
const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const META_RE = /^\s{2,}([a-z][a-z0-9_]*)\s*:\s*(.*)$/;
const CONFIRM_RE = /\[(?:CONFIRM|CONFIRMAR)\]/i;
const SOURCE_PATH_RE = /^(?:brain|docs)\/[^\s]+$/;
const SOURCE_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\S+$/;

const REQUIRED_KEYS = ["id", "date", "category", "confidence", "status", "source", "quote"] as const;
const KNOWN_KEYS = new Set<string>([
  ...REQUIRED_KEYS,
  "supersedes",
  "retired_on",
  "depends_on",
  "invalidated_on",
]);

const MAX_STATEMENT_CHARS = 400;
const MIN_QUOTE_CHARS = 6;
const MAX_QUOTE_CHARS = 400;

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** `depends_on: F-0002, F-0003` reads as `["F-0002", "F-0003"]`. */
function parseIdList(value: string): string[] {
  return value
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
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

/** Split a source into a repo-relative path (without `#anchor`) and the anchor. */
export function splitFactSource(source: string): { path: string | null; anchor: string | null } {
  const [head, ...rest] = source.split("#");
  const anchor = rest.length > 0 ? rest.join("#") : null;
  if (!SOURCE_PATH_RE.test(head)) return { path: null, anchor };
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
    const quote =
      quoteRaw.length >= 2 && quoteRaw.startsWith('"') && quoteRaw.endsWith('"')
        ? quoteRaw.slice(1, -1)
        : quoteRaw;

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
    if (meta.supersedes) record.supersedes = meta.supersedes;
    if (meta.retired_on) record.retiredOn = meta.retired_on;
    if (meta.depends_on !== undefined) record.dependsOn = parseIdList(meta.depends_on);
    if (meta.invalidated_on) record.invalidatedOn = meta.invalidated_on;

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
  const quote = record.quote;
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
  if (record.dependsOn && record.dependsOn.length > 0) {
    lines.push(`  depends_on: ${record.dependsOn.join(", ")}`);
  }
  if (record.invalidatedOn) lines.push(`  invalidated_on: ${record.invalidatedOn}`);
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

async function sourceText(dir: string, source: string): Promise<string | null> {
  const { path } = splitFactSource(source);
  if (!path) return null;
  if (isAbsolute(path) || path.includes("..")) return null;
  try {
    return stripFactMetadata(await readFile(resolve(dir, path), "utf8"));
  } catch {
    return null;
  }
}

function checkRecord(
  record: FactRecord,
  today: string,
  sources: Map<string, string | null>,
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

  if (!record.source) {
    push("error", "source is required (a brain/ path or a scheme like `telegram:...`).");
  } else if (!SOURCE_PATH_RE.test(record.source) && !SOURCE_SCHEME_RE.test(record.source)) {
    push(
      "error",
      `source \`${record.source}\` must be a brain/ or docs/ path (optionally with #anchor) or a scheme:value ref.`,
    );
  }

  if (!record.quote) {
    push("error", "quote is required: the words that support the statement.");
  } else if (record.quote.length < MIN_QUOTE_CHARS) {
    push("error", `quote is too short to verify (min ${MIN_QUOTE_CHARS} chars).`);
  } else if (record.quote.length > MAX_QUOTE_CHARS) {
    push("error", `quote is ${record.quote.length} chars; keep the cited fragment under ${MAX_QUOTE_CHARS}.`);
  } else {
    const sourcePath = splitFactSource(record.source).path;
    if (sourcePath) {
      const text = sources.get(sourcePath);
      if (text === null || text === undefined) {
        push("warn", `source file \`${sourcePath}\` not found; quote could not be checked.`);
      } else if (!normalize(text).includes(normalize(record.quote))) {
        push("error", `quote not found in ${sourcePath}: "${record.quote}".`);
      }
    }
  }

  if (record.dependsOn !== undefined) {
    if (record.dependsOn.length === 0) {
      push("error", "`depends_on` is empty; list the ids this fact rests on, or drop the field.");
    }
    const seen = new Set<string>();
    for (const dep of record.dependsOn) {
      if (!ID_RE.test(dep)) {
        push("error", `depends_on \`${dep}\` must look like F-0001.`);
      } else if (dep === record.id) {
        push("error", `fact \`${record.id}\` cannot depend on itself.`);
      } else if (seen.has(dep)) {
        push("error", `depends_on repeats \`${dep}\`.`);
      }
      seen.add(dep);
    }
  }

  if (record.invalidatedOn !== undefined) {
    if (!record.dependsOn || record.dependsOn.length === 0) {
      push(
        "error",
        "`invalidated_on` needs `depends_on`: only a fact that rests on another can be invalidated by it.",
      );
    }
    if (!isRealDate(record.invalidatedOn)) {
      push("error", `invalidated_on \`${record.invalidatedOn}\` must be a real calendar date as YYYY-MM-DD.`);
    } else {
      if (isRealDate(record.date) && record.invalidatedOn < record.date) {
        push("error", "invalidated_on is before date.");
      }
      if (record.invalidatedOn > today) {
        push("error", `invalidated_on \`${record.invalidatedOn}\` is in the future (today is ${today}).`);
      }
    }
    if (record.status === "retired") {
      push("error", "`invalidated_on` is not allowed when status is `retired`; retiring already stops the fact.");
    }
  }

  return issues;
}

export type FactDependencyState = {
  /** Ids of facts revoked with `status: retired`. */
  revoked: Set<string>;
  /** Ids of facts that carry `invalidated_on`. */
  invalidated: Set<string>;
  /** Revoked, invalidated, and everything resting on them, transitively. */
  blocked: Set<string>;
};

/**
 * Which facts an agent may still repeat. Revoking a fact (`status: retired`) or
 * invalidating one takes down every fact that declares it in `depends_on`, and
 * that propagates down the chain.
 */
export function computeFactDependencyState(records: FactRecord[]): FactDependencyState {
  const revoked = new Set<string>();
  const invalidated = new Set<string>();
  for (const record of records) {
    if (record.status === "retired") revoked.add(record.id);
    if (record.invalidatedOn) invalidated.add(record.id);
  }
  const blocked = new Set<string>([...revoked, ...invalidated]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const record of records) {
      if (blocked.has(record.id)) continue;
      if ((record.dependsOn ?? []).some((dep) => blocked.has(dep))) {
        blocked.add(record.id);
        changed = true;
      }
    }
  }
  return { revoked, invalidated, blocked };
}

/** Every dependency loop, as `[F-0001, F-0002, F-0001]`. */
function findDependencyCycles(records: FactRecord[], byId: Map<string, FactRecord>): string[][] {
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seen = new Set<string>();

  const visit = (id: string) => {
    const record = byId.get(id);
    if (!record) return;
    state.set(id, 1);
    stack.push(id);
    for (const dep of record.dependsOn ?? []) {
      const depState = state.get(dep);
      if (depState === 1) {
        const loop = [...stack.slice(stack.indexOf(dep)), dep];
        const key = [...new Set(loop)].sort().join(",");
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push(loop);
        }
      } else if (!depState) {
        visit(dep);
      }
    }
    stack.pop();
    state.set(id, 2);
  };

  for (const record of records) if (!state.get(record.id)) visit(record.id);
  return cycles;
}

/** Checks that need the whole graph: the dependency exists, no loops, revocation carries. */
function checkDependencies(records: FactRecord[], byId: Map<string, FactRecord>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const state = computeFactDependencyState(records);

  for (const loop of findDependencyCycles(records, byId)) {
    const first = byId.get(loop[0]);
    const at = first ? `${first.path}:${first.line}` : "brain/facts/";
    issues.push({
      level: "error",
      message: `${at} facts ${loop.join(" → ")} form a dependency cycle; a fact cannot rest on itself.`,
    });
  }

  for (const record of records) {
    const deps = record.dependsOn ?? [];
    if (deps.length === 0) continue;
    const at = `${record.path}:${record.line}`;

    for (const dep of deps) {
      if (!ID_RE.test(dep)) continue;
      const target = byId.get(dep);
      if (!target) {
        issues.push({
          level: "error",
          message: `${at} fact \`${record.id}\` depends on \`${dep}\`, which is not a fact in brain/facts/.`,
        });
        continue;
      }
      if (target.status === "superseded") {
        issues.push({
          level: "warn",
          message: `${at} fact \`${record.id}\` depends on \`${dep}\`, which is superseded; point at the fact that supersedes it.`,
        });
      }
      if (target.confidence === "confirm") {
        issues.push({
          level: "warn",
          message: `${at} fact \`${record.id}\` rests on \`${dep}\`, which is still [CONFIRM]; confirm it before relying on this one.`,
        });
      }
      if (record.invalidatedOn && isRealDate(record.invalidatedOn)) {
        const since = target.status === "retired" ? target.retiredOn : target.invalidatedOn;
        if (since && isRealDate(since) && record.invalidatedOn < since) {
          issues.push({
            level: "error",
            message: `${at} invalidated_on \`${record.invalidatedOn}\` is before \`${dep}\` stopped being usable (\`${since}\`).`,
          });
        }
      }
    }

    if (record.status === "retired") continue;

    const blocking = deps.filter((dep) => state.blocked.has(dep));
    if (blocking.length > 0 && !record.invalidatedOn) {
      const dep = blocking[0];
      const target = byId.get(dep);
      const why =
        target?.status === "retired"
          ? `was revoked${target.retiredOn ? ` on ${target.retiredOn}` : ""}`
          : `is invalidated${target?.invalidatedOn ? ` on ${target.invalidatedOn}` : ""}`;
      issues.push({
        level: "error",
        message: `${at} fact \`${record.id}\` depends on \`${dep}\`, which ${why}; set \`invalidated_on: YYYY-MM-DD\` on \`${record.id}\` or retire it.`,
      });
    }
    if (record.invalidatedOn && blocking.length === 0) {
      issues.push({
        level: "error",
        message: `${at} fact \`${record.id}\` is invalidated, but nothing it depends on is revoked or invalidated; drop \`invalidated_on\`.`,
      });
    }
  }

  return issues;
}

/**
 * Validate the provenance format across every markdown file in `brain/facts/`.
 * Legacy bullets (no metadata block) are counted, not failed.
 */
export async function validateFactFormatInDir(
  dir: string,
  opts: { today?: string } = {},
): Promise<FactFormatReport> {
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const files = (await listBrainFiles(dir)).filter((p) => p.startsWith("brain/facts/"));
  const issues: ValidationIssue[] = [];
  const records: FactRecord[] = [];
  let legacyBullets = 0;

  for (const path of files) {
    const text = await readBrainFile(dir, path);
    const parsed = parseFactRecordsFromMarkdown(path, text);
    records.push(...parsed.records);
    legacyBullets += parsed.legacyBullets;
  }

  const byId = new Map<string, FactRecord>();
  for (const record of records) {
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
  for (const record of records) {
    const sourcePath = splitFactSource(record.source).path;
    if (!sourcePath || sources.has(sourcePath)) continue;
    sources.set(sourcePath, await sourceText(dir, sourcePath));
  }

  for (const record of records) {
    issues.push(...checkRecord(record, today, sources));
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

  issues.push(...checkDependencies(records, byId));

  const dependencyState = computeFactDependencyState(records);
  const blockedIds = [...dependencyState.blocked].sort();
  if (blockedIds.length > 0) {
    issues.push({
      level: "warn",
      message: `Blocked: ${blockedIds.join(", ")} are retired, invalidated or rest on one that is. Agents must not repeat them; see \`depends_on\` in FACT-FORMAT.md.`,
    });
  }

  const ok = !issues.some((issue) => issue.level === "error");
  return { ok, issues, records, legacyBullets, blockedIds };
}

/** Convenience wrapper matching the shape the CLI prints for `brain validate`. */
export async function validateFactFormat(
  dir: string,
  opts: { today?: string } = {},
): Promise<ValidationResult & { records: FactRecord[] }> {
  const report = await validateFactFormatInDir(dir, opts);
  return { ok: report.ok, issues: report.issues, records: report.records };
}
