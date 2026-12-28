import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  INBOX_FILE,
  INBOX_PREFIX,
  isInboxPath,
  listBrainFiles,
  readBrainFile,
} from "./brain-files.js";
import {
  FACT_CATEGORIES,
  parseFactRecordsFromMarkdown,
  quoteIsInSource,
  readFactSourceText,
  renderFactRecord,
  splitFactSource,
  type FactCategory,
  type FactRecord,
} from "./fact-format.js";
import { normalizeForDedupe } from "./text-dedupe.js";

/**
 * The capture loop: an agent writes what it learned into the brain instead of waiting for a
 * person to type it.
 *
 * Two tiers, one format (FACT-FORMAT.md):
 *
 * - **Verified** (`confidence: confirmed`): the source is a file in the repo and the quote is in
 *   it, so the validator can check the fact by itself. Written straight into `brain/facts/`.
 * - **Pending** (`confidence: confirm`): the quote cannot be checked against a file (a price only
 *   the owner knows, a promise to a client). It names an `owner`, keeps `[CONFIRM]`, and waits in
 *   `brain/_inbox/pending.md` until a person runs `brain promote`.
 *
 * Nothing an agent writes can reach an agent answer without passing one of those two doors:
 * search reads `brain/facts/` and `brain/open-questions.md`, never the inbox.
 */

export type FactProposal = {
  /** One sentence an agent may repeat. A leading `[CONFIRM]` is stripped; the tier decides it. */
  statement: string;
  /** Repo path (`packages/core/src/ask.ts`) or a `scheme:value` ref (`telegram:2026-12-28T09:47`). */
  source: string;
  /** Verbatim words from the source. */
  quote: string;
  category: FactCategory;
  /** Who confirms or approved it. Required when the quote cannot be checked against a file. */
  owner?: string;
  /** ISO date; defaults to today. */
  date?: string;
  /** Where a verified fact is written. Defaults to `brain/facts/project.md`. */
  file?: string;
};

export type CaptureOutcomeKind = "written" | "pending" | "duplicate" | "invalid";

export type CaptureOutcome = {
  statement: string;
  kind: CaptureOutcomeKind;
  tier: "verified" | "pending" | null;
  id?: string;
  path?: string;
  reason?: string;
};

export type CaptureReport = {
  ok: boolean;
  outcomes: CaptureOutcome[];
  written: FactRecord[];
  pending: FactRecord[];
};

export type PromoteResult = {
  record: FactRecord;
  path: string;
  from: string;
};

const DEFAULT_FACTS_FILE = "brain/facts/project.md";
const MAX_STATEMENT_CHARS = 400;
const MIN_QUOTE_CHARS = 6;
const MAX_QUOTE_CHARS = 400;
const CONFIRM_PREFIX_RE = /^\s*\[(?:CONFIRM|CONFIRMAR)\]\s*/i;

function todayIso(now?: Date): string {
  return (now ?? new Date()).toISOString().slice(0, 10);
}

function assertFactsFile(file: string): string {
  const trimmed = file.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!trimmed.startsWith("brain/facts/") || trimmed.includes("..") || trimmed.endsWith("/")) {
    throw new Error("A verified fact is written inside brain/facts/ (e.g. brain/facts/project.md).");
  }
  return trimmed;
}

/** Next free id across the facts files and the inbox, so an id never means two things. */
function nextId(records: FactRecord[]): string {
  let max = 0;
  for (const record of records) {
    const match = record.id.match(/^F-(\d+)$/);
    if (!match) continue;
    max = Math.max(max, Number(match[1]));
  }
  return `F-${String(max + 1).padStart(4, "0")}`;
}

/** Bullets in a facts file that have no provenance block: they are still truth, so dedupe against them. */
function legacyStatements(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*[*-]\s+(.*\S)\s*$/)?.[1])
    .filter((line): line is string => Boolean(line));
}

type Corpus = {
  records: FactRecord[];
  factsFiles: string[];
  statements: Array<{ text: string; where: string }>;
};

async function readCorpus(dir: string): Promise<Corpus> {
  const files = await listBrainFiles(dir);
  const factsFiles = files.filter((path) => path.startsWith("brain/facts/"));
  const records: FactRecord[] = [];
  const statements: Array<{ text: string; where: string }> = [];

  for (const path of factsFiles) {
    const text = await readBrainFile(dir, path);
    for (const record of parseFactRecordsFromMarkdown(path, text).records) {
      records.push(record);
      statements.push({ text: record.statement, where: `${record.path}:${record.line}` });
    }
    for (const bullet of legacyStatements(text)) {
      if (statements.some((item) => normalizeForDedupe(item.text) === normalizeForDedupe(bullet))) continue;
      statements.push({ text: bullet, where: path });
    }
  }

  for (const path of files.filter((p) => isInboxPath(p) && !p.endsWith("/README.md"))) {
    const text = await readBrainFile(dir, path);
    for (const record of parseFactRecordsFromMarkdown(path, text).records) {
      records.push(record);
      statements.push({ text: record.statement, where: `${record.path}:${record.line}` });
    }
  }

  return { records, factsFiles, statements };
}

/** Same sentence, or one that already contains the other. Catches re-capturing a fact in other words. */
function findDuplicate(statement: string, corpus: Corpus): string | null {
  const needle = normalizeForDedupe(statement);
  if (!needle) return null;
  for (const item of corpus.statements) {
    const hay = normalizeForDedupe(item.text);
    if (!hay) continue;
    if (hay === needle) return item.where;
    if (needle.length >= 24 && (hay.includes(needle) || needle.includes(hay))) return item.where;
  }
  return null;
}

async function appendRecord(dir: string, relPath: string, record: FactRecord, header?: string): Promise<void> {
  const full = resolve(dir, relPath);
  let text = "";
  try {
    text = await readFile(full, "utf8");
  } catch {
    await mkdir(dirname(full), { recursive: true });
    text = header ? `${header}\n` : "";
  }
  const body = text.replace(/\s*$/, "");
  const next = `${body}${body ? "\n\n" : ""}${renderFactRecord(record)}`;
  await writeFile(full, next, "utf8");
}

const INBOX_HEADER = `# Pending facts

Facts an agent could not check against the repo: a price, a promise, a decision taken in a
conversation. Each one names its owner and carries \`[CONFIRM]\`. Approve one with
\`brain promote <id>\`; nothing here is used to answer anyone until it is promoted.`;

/**
 * Write proposals into the brain. Verified ones go to `brain/facts/` now; the rest wait in the
 * inbox. Duplicates are reported and skipped, never rewritten.
 */
export async function captureFacts(
  dir: string,
  proposals: FactProposal[],
  opts: { now?: Date } = {},
): Promise<CaptureReport> {
  const today = todayIso(opts.now);
  const corpus = await readCorpus(dir);
  const outcomes: CaptureOutcome[] = [];
  const written: FactRecord[] = [];
  const pending: FactRecord[] = [];

  for (const proposal of proposals) {
    const rawStatement = (proposal.statement ?? "").trim();
    const statement = rawStatement.replace(CONFIRM_PREFIX_RE, "").trim();
    const source = (proposal.source ?? "").trim();
    const quote = (proposal.quote ?? "").trim();
    const owner = (proposal.owner ?? "").trim();
    const invalid = (reason: string) => {
      outcomes.push({ statement: statement || rawStatement, kind: "invalid", tier: null, reason });
    };

    if (!statement) {
      invalid("the statement is empty.");
      continue;
    }
    if (statement.length > MAX_STATEMENT_CHARS) {
      invalid(`the statement is ${statement.length} chars; keep it under ${MAX_STATEMENT_CHARS}.`);
      continue;
    }
    if (!(FACT_CATEGORIES as readonly string[]).includes(proposal.category)) {
      invalid(`category must be one of: ${FACT_CATEGORIES.join(", ")}.`);
      continue;
    }
    if (!source) {
      invalid("a fact needs a source: the file or the message it came from.");
      continue;
    }
    if (quote.length < MIN_QUOTE_CHARS || quote.length > MAX_QUOTE_CHARS) {
      invalid(`the quote must be ${MIN_QUOTE_CHARS} to ${MAX_QUOTE_CHARS} chars of the source's own words.`);
      continue;
    }

    const verified = await quoteIsInSource(dir, source, quote);
    const sourcePath = splitFactSource(source).path;
    const sourceText = sourcePath ? await readFactSourceText(dir, source) : null;
    if (sourcePath && sourceText !== null && !verified) {
      // The file is there and the words are not: a wrong quote, not a fact waiting for a person.
      invalid(`the quote is not in ${sourcePath}; cite the words that are.`);
      continue;
    }
    if (!verified && !owner) {
      invalid(
        sourcePath
          ? `source file ${sourcePath} does not exist, so the fact needs an owner.`
          : "this source cannot be checked against a file, so the fact needs an owner.",
      );
      continue;
    }

    const duplicate = findDuplicate(statement, corpus);
    if (duplicate) {
      outcomes.push({
        statement,
        kind: "duplicate",
        tier: verified ? "verified" : "pending",
        reason: `already recorded at ${duplicate}.`,
      });
      continue;
    }

    const id = nextId(corpus.records);
    const record: FactRecord = {
      statement: verified ? statement : `[CONFIRM] ${statement}`,
      id,
      date: proposal.date ?? today,
      category: proposal.category,
      confidence: verified ? "confirmed" : "confirm",
      status: "active",
      source,
      quote,
      section: "",
      path: verified ? assertFactsFile(proposal.file ?? DEFAULT_FACTS_FILE) : INBOX_FILE,
      line: 0,
    };
    if (owner) record.owner = owner;

    if (verified) {
      const target = assertFactsFile(proposal.file ?? DEFAULT_FACTS_FILE);
      await appendRecord(dir, target, record, `# Facts — captured\n`);
      written.push({ ...record, path: target });
      outcomes.push({ statement, kind: "written", tier: "verified", id, path: target });
    } else {
      await appendRecord(dir, INBOX_FILE, record, INBOX_HEADER);
      pending.push({ ...record, path: INBOX_FILE });
      outcomes.push({ statement, kind: "pending", tier: "pending", id, path: INBOX_FILE });
    }

    // The next proposal dedupes against this one too.
    corpus.records.push(record);
    corpus.statements.push({ text: record.statement, where: `${record.path} (new)` });
  }

  return {
    ok: outcomes.every((outcome) => outcome.kind !== "invalid"),
    outcomes,
    written,
    pending,
  };
}

/** Pending records, newest last. Reads `brain/_inbox/` directly: it is not truth, so search skips it. */
export async function listPendingFacts(dir: string): Promise<FactRecord[]> {
  let files: string[];
  try {
    files = (await listBrainFiles(dir)).filter((p) => isInboxPath(p) && !p.endsWith("/README.md"));
  } catch {
    return [];
  }
  const pending: FactRecord[] = [];
  for (const path of files) {
    const text = await readBrainFile(dir, path);
    pending.push(...parseFactRecordsFromMarkdown(path, text).records);
  }
  return pending;
}

/** Remove one record block from the inbox file, keeping everything else byte for byte. */
async function removeRecordFromInbox(dir: string, record: FactRecord): Promise<void> {
  const full = resolve(dir, record.path);
  const text = await readFile(full, "utf8");
  const lines = text.split(/\r?\n/);
  const start = record.line - 1;
  if (start < 0 || start >= lines.length) throw new Error(`Record ${record.id} is no longer in ${record.path}.`);
  let end = start + 1;
  while (end < lines.length) {
    const line = lines[end];
    if (line.trim() === "" || /^\s{2,}[a-z][a-z0-9_]*\s*:/.test(line)) {
      end++;
      continue;
    }
    break;
  }
  const kept = [...lines.slice(0, start), ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n");
  await writeFile(full, kept.replace(/\s*$/, "\n"), "utf8");
}

/**
 * A person approves a pending fact: it leaves the inbox, drops `[CONFIRM]`, and lands in
 * `brain/facts/` with the approver's name as `owner`. Git records who did it and when.
 */
export async function promoteFact(
  dir: string,
  input: { id: string; by: string; file?: string; now?: Date },
): Promise<PromoteResult> {
  const by = input.by.trim();
  if (!by) throw new Error("Pass --by: the person approving this fact.");
  const pending = await listPendingFacts(dir);
  const record = pending.find((item) => item.id === input.id);
  if (!record) throw new Error(`No pending fact ${input.id} in ${INBOX_PREFIX}.`);
  if (!record.quote) throw new Error(`Pending fact ${record.id} has no quote; fix it in the inbox first.`);

  const target = assertFactsFile(input.file ?? DEFAULT_FACTS_FILE);
  const promoted: FactRecord = {
    ...record,
    statement: record.statement.replace(CONFIRM_PREFIX_RE, "").trim(),
    confidence: "confirmed",
    status: "active",
    owner: by,
    date: todayIso(input.now),
    path: target,
    line: 0,
  };
  await appendRecord(dir, target, promoted, `# Facts — captured\n`);
  await removeRecordFromInbox(dir, record);
  return { record: promoted, path: target, from: record.path };
}

/** Parse proposals from a JSON file: one object or an array of them. */
export function parseProposals(json: unknown): FactProposal[] {
  const rows = Array.isArray(json) ? json : [json];
  return rows.map((row, index) => {
    if (!row || typeof row !== "object") throw new Error(`Proposal ${index + 1} is not an object.`);
    const value = row as Record<string, unknown>;
    return {
      statement: String(value.statement ?? ""),
      source: String(value.source ?? ""),
      quote: String(value.quote ?? ""),
      category: String(value.category ?? "") as FactCategory,
      owner: value.owner === undefined ? undefined : String(value.owner),
      date: value.date === undefined ? undefined : String(value.date),
      file: value.file === undefined ? undefined : String(value.file),
    };
  });
}
