/**
 * Facts the MCP server may *propose*, and the one path by which a proposal
 * becomes knowledge.
 *
 * Rules (see packages/mcp/README.md):
 * 1. The agent never writes a fact. It proposes one; the proposal lands in
 *    `brain/drafts/` carrying the [CONFIRM] marker, the quote it comes from and
 *    the file it came from.
 * 2. Nothing reaches `brain/facts/` without `confirmDraft`, which takes the
 *    draft id and the owner's yes.
 * 3. The fact is validated with the validator `brain validate` already runs. If
 *    it does not pass, the write is rolled back.
 * 4. An existing fact is never overwritten. A duplicate statement stops the
 *    write and nothing is touched.
 * 5. Every write returns a diff, so a person can review what changed.
 */
import { mkdir, readFile, realpath, readdir, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  FACT_CATEGORIES,
  buildClaimsIndex,
  checkProposal,
  isMostlyContained,
  listBrainFiles,
  normalizeForDedupe,
  parseFactRecordsFromMarkdown,
  readBrainFile,
  renderFactRecord,
  validateBrainDir,
  validateFactFormatInDir,
  type FactCategory,
  type FactRecord,
  type ValidationIssue,
} from "@agentkbase/core";
import { unifiedDiff } from "./diff.js";

export const DRAFTS_DIR = "brain/drafts";
export const DEFAULT_TARGET = "brain/facts/project.md";

const CONFIRM_RE = / ?\[(?:CONFIRM|CONFIRMAR)\]/gi;
const HAS_CONFIRM_RE = /\[(?:CONFIRM|CONFIRMAR)\]/i;
const DRAFT_ID_RE = /^D-\d{8}T\d{6}-[0-9a-f]{4}$/;
const SOURCE_PATH_RE = /^(?:[A-Za-z0-9._-]+\/)+[A-Za-z0-9._-]+\.[A-Za-z0-9]+$/;
const SOURCE_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\S+$/;
const TARGET_RE = /^brain\/facts\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.md$/;
const FACT_ID_RE = /^F-(\d{4,6})$/;
const MAX_STATEMENT = 400;
const MIN_QUOTE = 6;
const MAX_QUOTE = 400;

export type DraftStatus = "draft" | "confirmed" | "rejected";

export type FactDraft = {
  id: string;
  /** Repo-relative path of the draft file. */
  path: string;
  status: DraftStatus;
  created: string;
  /** Where the proposal came from: a ref (`telegram:…`, `call:…`) or a brain path. */
  origin: string;
  /** Facts file the confirmed fact will be written to. */
  target: string;
  category: FactCategory;
  source: string;
  quote: string;
  /** The proposed bullet, as stored, with its [CONFIRM] marker. */
  statement: string;
  /**
   * True when the quote was found in the file the source names, so the brain
   * checked it. False when nothing could check it: a call, a message, a price
   * only the owner knows. Either way an owner's yes is what writes the fact.
   */
  checked: boolean;
  /** Identity that proposed it, as the transport reported it. */
  proposedBy?: string;
  decided?: string;
  approvedBy?: string;
  factId?: string;
  reason?: string;
};

export type ConfirmFact = {
  id: string;
  path: string;
  line: number;
  statement: string;
  category: FactCategory;
  confidence: "confirmed";
  status: "active";
  source: string;
  quote: string;
};

export type ConfirmOutcome =
  | {
      ok: true;
      dryRun: boolean;
      draft: FactDraft;
      fact: ConfirmFact;
      diff: string;
      draftDiff: string;
      validation: { ok: boolean; status: string; issues: ValidationIssue[] };
      warnings: string[];
    }
  | {
      ok: false;
      reason: "not_found" | "already_decided" | "duplicate" | "invalid" | "target_missing";
      message: string;
      draft?: FactDraft;
      issues?: ValidationIssue[];
      existing?: { id?: string; path: string; line: number; text: string; status: string };
      warnings?: string[];
    };

export class DraftError extends Error {}

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function singleLine(value: string, field: string): string {
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) throw new DraftError(`${field} is empty.`);
  return trimmed;
}

function today(now?: Date): string {
  return (now ?? new Date()).toISOString().slice(0, 10);
}

function stamp(now?: Date): string {
  return (now ?? new Date()).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function newDraftId(now?: Date): string {
  const iso = (now ?? new Date()).toISOString();
  const compact = iso.slice(0, 19).replace(/[-:]/g, "").replace("T", "T");
  const suffix = Math.random().toString(16).slice(2, 6);
  return `D-${compact}-${suffix}`;
}

/** Repo root plus the real `brain/` and `brain/drafts/` paths, symlink-checked. */
async function draftsLocation(root: string): Promise<{ dir: string; drafts: string }> {
  let brain: string;
  try {
    brain = await realpath(resolve(root, "brain"));
  } catch {
    throw new DraftError(`No brain/ directory at ${root}.`);
  }
  const dir = resolve(brain, "drafts");
  await mkdir(dir, { recursive: true });
  const real = await realpath(dir);
  if (!isInside(brain, real)) {
    throw new DraftError("brain/drafts resolves outside brain/; refusing to write drafts there.");
  }
  return { dir: brain, drafts: real };
}

/** Drop the [CONFIRM] marker a proposal carries, and tidy the space it left. */
export function confirmedStatement(statement: string): string {
  return statement
    .replace(CONFIRM_RE, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Draft files
// ---------------------------------------------------------------------------

type FrontMatter = Record<string, string>;

function renderFrontMatter(meta: FrontMatter): string {
  const lines = ["---"];
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined || value === "") continue;
    lines.push(`${key}: ${value}`);
  }
  lines.push("---");
  return lines.join("\n");
}

export function renderDraft(draft: FactDraft): string {
  const meta: FrontMatter = {
    draft: draft.id,
    status: draft.status,
    created: draft.created,
    origin: draft.origin,
    target: draft.target,
    category: draft.category,
    source: draft.source,
    quote: JSON.stringify(draft.quote),
    checked: draft.checked ? "source" : "none",
    proposed_by: draft.proposedBy ?? "",
    decided: draft.decided ?? "",
    approved_by: draft.approvedBy ?? "",
    fact_id: draft.factId ?? "",
    reason: draft.reason ?? "",
  };
  const checkNote = draft.checked
    ? `Checked: the quote is in ${draft.source}.`
    : "Not checked: nothing in the brain holds these words. Only a person can confirm them.";

  const decidedNote =
    draft.status === "confirmed"
      ? `Confirmed by ${draft.approvedBy ?? "the owner"} as ${draft.factId ?? "a fact"} on ${draft.decided ?? ""}. The fact now lives in ${draft.target}.`
      : draft.status === "rejected"
        ? `Rejected by the owner on ${draft.decided ?? ""}${draft.reason ? `: ${draft.reason}` : ""}. Kept for the record; nothing was written to brain/facts/.`
        : "A proposal, not knowledge yet. `brain_confirm_draft` turns it into a fact after the owner says yes; `brain_reject_draft` drops it.";

  return [
    renderFrontMatter(meta),
    "",
    `# Draft ${draft.id}`,
    "",
    `> ${decidedNote}`,
    `> ${checkNote}`,
    "",
    `- ${draft.statement}`,
    "",
  ].join("\n");
}

function parseDraft(path: string, text: string): FactDraft {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const meta: FrontMatter = {};
  let index = 0;
  if (lines[0]?.trim() === "---") {
    index = 1;
    for (; index < lines.length; index++) {
      if (lines[index].trim() === "---") {
        index++;
        break;
      }
      const match = lines[index].match(/^([a-z][a-z0-9_]*)\s*:\s*(.*)$/);
      if (match) meta[match[1]] = match[2].trim();
    }
  }

  let statement = "";
  for (; index < lines.length; index++) {
    const bullet = lines[index].match(/^\s*[-*]\s+(.*\S)\s*$/);
    if (bullet) {
      statement = bullet[1];
      break;
    }
  }

  const quoteRaw = meta.quote ?? "";
  let quote = quoteRaw;
  if (quoteRaw.startsWith('"')) {
    try {
      quote = JSON.parse(quoteRaw) as string;
    } catch {
      quote = quoteRaw.replace(/^"|"$/g, "");
    }
  }

  const status = (meta.status ?? "draft") as DraftStatus;
  return {
    id: meta.draft ?? "",
    path,
    status,
    created: meta.created ?? "",
    origin: meta.origin ?? "",
    target: meta.target ?? DEFAULT_TARGET,
    category: (meta.category ?? "") as FactCategory,
    source: meta.source ?? "",
    quote,
    statement,
    checked: (meta.checked ?? "").trim() === "source",
    proposedBy: meta.proposed_by || undefined,
    decided: meta.decided || undefined,
    approvedBy: meta.approved_by || undefined,
    factId: meta.fact_id || undefined,
    reason: meta.reason || undefined,
  };
}

function assertDraftId(id: string): string {
  const trimmed = id.trim();
  if (!DRAFT_ID_RE.test(trimmed)) {
    throw new DraftError(`Draft id \`${id}\` must look like D-20261229T161500-ab12.`);
  }
  return trimmed;
}

async function readDraft(root: string, id: string): Promise<FactDraft> {
  const { drafts } = await draftsLocation(root);
  const safe = assertDraftId(id);
  const full = join(drafts, `${safe}.md`);
  let text: string;
  try {
    text = await readFile(full, "utf8");
  } catch {
    throw new DraftError(`No draft ${safe} in ${DRAFTS_DIR}/.`);
  }
  const draft = parseDraft(`${DRAFTS_DIR}/${safe}.md`, text);
  if (draft.id !== safe) {
    throw new DraftError(`${DRAFTS_DIR}/${safe}.md does not describe draft ${safe}.`);
  }
  return draft;
}

async function writeDraft(root: string, draft: FactDraft): Promise<void> {
  const { drafts } = await draftsLocation(root);
  await writeFile(join(drafts, `${draft.id}.md`), renderDraft(draft), "utf8");
}

/** All drafts on disk, newest first. */
export async function listDrafts(
  root: string,
  opts: { status?: DraftStatus } = {},
): Promise<FactDraft[]> {
  const { drafts } = await draftsLocation(root);
  let names: string[];
  try {
    names = await readdir(drafts);
  } catch {
    return [];
  }
  const out: FactDraft[] = [];
  for (const name of names.sort().reverse()) {
    if (!name.endsWith(".md") || !name.startsWith("D-")) continue;
    try {
      const draft = parseDraft(`${DRAFTS_DIR}/${name}`, await readFile(join(drafts, name), "utf8"));
      if (opts.status && draft.status !== opts.status) continue;
      out.push(draft);
    } catch {
      continue;
    }
  }
  out.sort((a, b) => b.created.localeCompare(a.created) || b.id.localeCompare(a.id));
  return out;
}

/** How many proposals are waiting for a person. */

// ---------------------------------------------------------------------------
// Numbering: the numbers in "ver 3", "ok 3", "cambia 3 ..." come from the last
// listing, so a new listing renumbers. The order is stored on disk instead of
// recomputed, because a number must never resolve to a draft the person did not
// see in that listing.
// ---------------------------------------------------------------------------

const LISTING_FILE = ".listing.json";

export type DraftListing = { at: string; ids: string[] };

async function listingPath(root: string): Promise<string> {
  const { drafts } = await draftsLocation(root);
  return join(drafts, LISTING_FILE);
}

/** Store the order the person just saw. Every listing renumbers. */
export async function recordListing(
  root: string,
  drafts: FactDraft[],
  now?: Date,
): Promise<DraftListing> {
  const listing: DraftListing = { at: stamp(now), ids: drafts.map((draft) => draft.id) };
  await writeFile(await listingPath(root), `${JSON.stringify(listing, null, 2)}\n`, "utf8");
  return listing;
}

export async function readListing(root: string): Promise<DraftListing | null> {
  try {
    const parsed = JSON.parse(await readFile(await listingPath(root), "utf8")) as DraftListing;
    if (!parsed || !Array.isArray(parsed.ids)) return null;
    return { at: parsed.at ?? "", ids: parsed.ids.filter((id) => typeof id === "string") };
  } catch {
    return null;
  }
}

export type DraftRef = { id?: string; n?: number };

/** A draft by id, or by its number in the last listing. */
export async function resolveDraftRef(
  root: string,
  ref: DraftRef,
): Promise<{ ok: true; draft: FactDraft } | { ok: false; message: string }> {
  const id = ref.id?.trim();
  if (id) {
    try {
      return { ok: true, draft: await readDraft(root, id) };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Unknown draft." };
    }
  }
  if (typeof ref.n === "number") {
    const listing = await readListing(root);
    if (!listing || listing.ids.length === 0) {
      return {
        ok: false,
        message:
          "There is no listing yet. Call brain_list_drafts first: the numbers come from the last listing.",
      };
    }
    const listed = listing.ids[ref.n - 1];
    if (!listed) {
      return {
        ok: false,
        message: `There is no draft ${ref.n} in the last listing (${listing.ids.length} pending). Call brain_list_drafts and look again.`,
      };
    }
    try {
      return { ok: true, draft: await readDraft(root, listed) };
    } catch {
      return {
        ok: false,
        message: `Draft ${ref.n} of the last listing (${listed}) is no longer there. Call brain_list_drafts and look again.`,
      };
    }
  }
  return { ok: false, message: "Pass the draft id, or n from the last brain_list_drafts listing." };
}

export async function countPendingDrafts(root: string): Promise<number> {
  return (await listDrafts(root, { status: "draft" })).length;
}

// ---------------------------------------------------------------------------
// Propose
// ---------------------------------------------------------------------------

export type ProposeInput = {
  statement: string;
  quote: string;
  source: string;
  category: string;
  origin?: string;
  target?: string;
  /** Identity that proposed it, as the transport reported it. */
  proposedBy?: string;
  now?: Date;
};

export type ProposeOutcome = {
  draft: FactDraft;
  diff: string;
  warnings: string[];
};

export async function proposeFact(root: string, input: ProposeInput): Promise<ProposeOutcome> {
  const statementRaw = singleLine(input.statement ?? "", "statement");
  const statement = confirmedStatement(statementRaw);
  if (!statement) throw new DraftError("statement is empty once the [CONFIRM] marker is removed.");
  if (HAS_CONFIRM_RE.test(statement)) {
    throw new DraftError("statement still carries a [CONFIRM] marker after cleanup.");
  }
  if (statement.length > MAX_STATEMENT) {
    throw new DraftError(`statement is ${statement.length} chars; keep it under ${MAX_STATEMENT}.`);
  }

  const quote = singleLine(input.quote ?? "", "quote");
  if (quote.length < MIN_QUOTE) {
    throw new DraftError(`quote is too short to verify (min ${MIN_QUOTE} chars): cite the words.`);
  }
  if (quote.length > MAX_QUOTE) {
    throw new DraftError(`quote is ${quote.length} chars; keep the cited fragment under ${MAX_QUOTE}.`);
  }

  const source = singleLine(input.source ?? "", "source");
  if (!SOURCE_PATH_RE.test(source) && !SOURCE_SCHEME_RE.test(source)) {
    throw new DraftError(
      `source \`${source}\` must be a brain/ or docs/ path (optionally with #anchor) or a scheme:value ref such as telegram:2026-12-29T10:00.`,
    );
  }
  const sourcePath = source.split("#")[0];
  if (SOURCE_PATH_RE.test(source) && (sourcePath.includes("..") || isAbsolute(sourcePath))) {
    throw new DraftError(`source path \`${sourcePath}\` must stay inside the repo.`);
  }

  const category = singleLine(input.category ?? "", "category");
  if (!(FACT_CATEGORIES as readonly string[]).includes(category)) {
    throw new DraftError(`category \`${category}\` must be one of: ${FACT_CATEGORIES.join(", ")}.`);
  }

  const origin = input.origin ? singleLine(input.origin, "origin") : source;
  const target = input.target ? singleLine(input.target, "target") : DEFAULT_TARGET;
  if (!TARGET_RE.test(target)) {
    throw new DraftError(`target \`${target}\` must be a markdown file under brain/facts/.`);
  }

  const warnings: string[] = [];
  let targetText: string;
  try {
    targetText = await readBrainFile(root, target);
  } catch {
    throw new DraftError(
      `target ${target} does not exist yet. Point the proposal at an existing facts file (default ${DEFAULT_TARGET}).`,
    );
  }
  if (!/^##\s+Ground truth\s*$/im.test(targetText)) {
    warnings.push(`${target} has no "## Ground truth" heading; the fact will be appended at the end of the file.`);
  }

  // Can the brain check these words by itself? A wrong quote is refused here, at
  // the point the agent can still fix it; anything uncheckable is still a draft.
  const check = await checkProposal(root, { source, quote });
  if (!check.checked && check.reason === "quote-not-found") {
    throw new DraftError(check.message);
  }
  if (!check.checked && check.reason === "file-missing") {
    warnings.push(check.message);
  }

  const duplicate = await findDuplicate(root, statement);
  if (duplicate) {
    warnings.push(
      `the brain already says this at ${duplicate.path}:${duplicate.line}${duplicate.id ? ` (${duplicate.id})` : ""}; confirming will refuse it.`,
    );
  }

  const now = input.now;
  const draft: FactDraft = {
    id: newDraftId(now),
    path: `${DRAFTS_DIR}/${""}`,
    status: "draft",
    created: stamp(now),
    origin,
    target,
    category: category as FactCategory,
    source,
    quote,
    statement: `${statement} [CONFIRM]`,
    checked: check.checked,
    proposedBy: input.proposedBy,
  };
  draft.path = `${DRAFTS_DIR}/${draft.id}.md`;
  await writeDraft(root, draft);

  return {
    draft,
    diff: unifiedDiff("", renderDraft(draft), {
      oldLabel: "/dev/null",
      newLabel: draft.path,
    }),
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Facts on disk
// ---------------------------------------------------------------------------

type FactsSnapshot = {
  files: string[];
  records: FactRecord[];
};

async function snapshotFacts(root: string): Promise<FactsSnapshot> {
  const files = (await listBrainFiles(root)).filter((path) => path.startsWith("brain/facts/"));
  const records: FactRecord[] = [];
  for (const path of files) {
    const text = await readBrainFile(root, path);
    records.push(...parseFactRecordsFromMarkdown(path, text).records);
  }
  return { files, records };
}

async function findDuplicate(
  root: string,
  statement: string,
): Promise<{ id?: string; path: string; line: number; text: string; status: string } | null> {
  const target = confirmedStatement(statement);
  const claims = await buildClaimsIndex(root);
  for (const claim of claims) {
    const existing = confirmedStatement(claim.text);
    if (
      normalizeForDedupe(existing) !== normalizeForDedupe(target) &&
      !isMostlyContained(target, existing)
    ) {
      continue;
    }
    const record = (await snapshotFacts(root)).records.find(
      (item) => item.path === claim.path && item.line === claim.line,
    );
    return {
      id: record?.id,
      path: claim.path,
      line: claim.line,
      text: claim.text,
      status: record?.status ?? claim.status,
    };
  }
  return null;
}

function nextFactId(records: FactRecord[]): string {
  let max = 0;
  for (const record of records) {
    const match = record.id.match(FACT_ID_RE);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `F-${String(max + 1).padStart(4, "0")}`;
}

/** Insert a rendered record at the end of `## Ground truth`, or at the end of the file. */
export function appendToGroundTruth(text: string, block: string): string {
  const lines = text.replace(/\s+$/, "").split(/\r?\n/);
  const blockLines = block.replace(/\s+$/, "").split("\n");
  const heading = lines.findIndex((line) => /^##\s+Ground truth\s*$/i.test(line));

  if (heading < 0) {
    return `${[...lines, "", ...blockLines].join("\n")}\n`;
  }

  let end = lines.length;
  for (let i = heading + 1; i < lines.length; i++) {
    if (/^#{1,2}\s+/.test(lines[i])) {
      end = i;
      break;
    }
  }
  let insertAt = end;
  while (insertAt > heading + 1 && lines[insertAt - 1].trim() === "") insertAt--;

  const before = lines.slice(0, insertAt);
  const after = lines.slice(insertAt);
  const merged = [...before, "", ...blockLines];
  if (after.length > 0) merged.push("", ...after);
  return `${merged.join("\n")}\n`;
}

// ---------------------------------------------------------------------------
// Confirm / reject
// ---------------------------------------------------------------------------

export type ConfirmInput = {
  id?: string;
  /** Number in the last brain_list_drafts listing. */
  n?: number;
  approvedBy: string;
  statement?: string;
  dryRun?: boolean;
  now?: Date;
};

export async function confirmDraft(root: string, input: ConfirmInput): Promise<ConfirmOutcome> {
  const approvedBy = singleLine(input.approvedBy ?? "", "approvedBy");
  const dryRun = input.dryRun === true;

  const resolved = await resolveDraftRef(root, { id: input.id, n: input.n });
  if (!resolved.ok) {
    return { ok: false, reason: "not_found", message: resolved.message };
  }
  const draft = resolved.draft;
  if (draft.status !== "draft") {
    return {
      ok: false,
      reason: "already_decided",
      message: `Draft ${draft.id} is already ${draft.status}${draft.factId ? ` as ${draft.factId}` : ""}. Nothing changed.`,
      draft,
    };
  }

  const statementSource = input.statement?.trim() ? input.statement : draft.statement;
  const statement = confirmedStatement(singleLine(statementSource, "statement"));
  if (!statement) {
    return { ok: false, reason: "invalid", message: "The confirmed statement is empty.", draft };
  }
  if (HAS_CONFIRM_RE.test(statement)) {
    return {
      ok: false,
      reason: "invalid",
      message: "The confirmed statement still carries a [CONFIRM] marker; a confirmed fact has none.",
      draft,
    };
  }
  if (statement.length > MAX_STATEMENT) {
    return {
      ok: false,
      reason: "invalid",
      message: `The confirmed statement is ${statement.length} chars; keep it under ${MAX_STATEMENT}.`,
      draft,
    };
  }

  const snapshot = await snapshotFacts(root);
  const duplicate = await findDuplicate(root, statement);
  if (duplicate) {
    return {
      ok: false,
      reason: "duplicate",
      message: `The brain already says this at ${duplicate.path}:${duplicate.line}${duplicate.id ? ` (${duplicate.id})` : ""}. Nothing was written; a correction is a new fact that supersedes the old one, which this tool does not do.`,
      draft,
      existing: duplicate,
    };
  }

  let targetPath: string;
  try {
    targetPath = await realpath(resolve(root, draft.target));
    const brain = await realpath(resolve(root, "brain"));
    if (!isInside(brain, targetPath)) {
      return {
        ok: false,
        reason: "target_missing",
        message: `${draft.target} resolves outside brain/; refusing to write there.`,
        draft,
      };
    }
  } catch {
    return {
      ok: false,
      reason: "target_missing",
      message: `${draft.target} does not exist; nothing was written.`,
      draft,
    };
  }

  const before = await readFile(targetPath, "utf8");
  const record: FactRecord = {
    statement,
    id: nextFactId(snapshot.records),
    date: today(input.now),
    category: draft.category,
    confidence: "confirmed",
    status: "active",
    source: draft.source,
    quote: draft.quote,
    section: "Ground truth",
    path: draft.target,
    line: 0,
  };
  const block = renderFactRecord(record);
  const after = appendToGroundTruth(before, block);
  const diff = unifiedDiff(before, after, { oldLabel: draft.target, newLabel: draft.target });

  const factsBefore = await validateFactFormatInDir(root);
  const errorsBefore = factsBefore.issues.filter((issue) => issue.level === "error").length;
  const warnings = factsBefore.issues
    .filter((issue) => issue.level === "warn")
    .map((issue) => issue.message);

  if (dryRun) {
    const preview = parseFactRecordsFromMarkdown(draft.target, after).records.find(
      (item) => item.id === record.id,
    );
    return {
      ok: true,
      dryRun: true,
      draft,
      fact: {
        id: record.id,
        path: draft.target,
        line: preview?.line ?? 0,
        statement,
        category: record.category,
        confidence: "confirmed",
        status: "active",
        source: record.source,
        quote: record.quote,
      },
      diff,
      draftDiff: "",
      validation: {
        ok: factsBefore.ok,
        status: factsBefore.ok ? "ok" : "failed",
        issues: factsBefore.issues,
      },
      warnings,
    };
  }

  await writeFile(targetPath, after, "utf8");

  const factsAfter = await validateFactFormatInDir(root);
  const errorsAfter = factsAfter.issues.filter((issue) => issue.level === "error");
  const written = factsAfter.records.find(
    (item) => item.id === record.id && item.path === draft.target && item.statement === statement,
  );

  if (errorsAfter.length > errorsBefore || !written) {
    await writeFile(targetPath, before, "utf8");
    return {
      ok: false,
      reason: "invalid",
      message:
        "The validator rejected the fact, so nothing was written: the facts file is back to how it was and the draft is still open.",
      draft,
      issues: errorsAfter,
      warnings,
    };
  }

  const confirmedDraft: FactDraft = {
    ...draft,
    status: "confirmed",
    decided: stamp(input.now),
    approvedBy,
    factId: record.id,
  };
  const draftBefore = renderDraft(draft);
  const draftAfter = renderDraft(confirmedDraft);
  await writeDraft(root, confirmedDraft);

  let validation: { ok: boolean; status: string; issues: ValidationIssue[] };
  try {
    const result = await validateBrainDir(root);
    validation = { ok: result.ok, status: result.status ?? "unknown", issues: result.issues };
  } catch (error) {
    validation = {
      ok: false,
      status: "unknown",
      issues: [
        {
          level: "warn",
          message: `Could not run the full brain check: ${error instanceof Error ? error.message : "unknown error"}`,
        },
      ],
    };
  }

  return {
    ok: true,
    dryRun: false,
    draft: confirmedDraft,
    fact: {
      id: record.id,
      path: draft.target,
      line: written.line,
      statement,
      category: record.category,
      confidence: "confirmed",
      status: "active",
      source: record.source,
      quote: record.quote,
    },
    diff,
    draftDiff: unifiedDiff(draftBefore, draftAfter, {
      oldLabel: draft.path,
      newLabel: draft.path,
    }),
    validation,
    warnings,
  };
}

export type RewordOutcome =
  | { ok: true; draft: FactDraft; diff: string }
  | { ok: false; reason: "not_found" | "already_decided" | "invalid"; message: string; draft?: FactDraft };

/**
 * "cambia N <texto nuevo>": replace the wording of a pending draft and show it
 * again. Nothing is written to `brain/facts/`.
 */
export async function rewordDraft(
  root: string,
  input: { id?: string; n?: number; statement: string; now?: Date },
): Promise<RewordOutcome> {
  const resolved = await resolveDraftRef(root, { id: input.id, n: input.n });
  if (!resolved.ok) return { ok: false, reason: "not_found", message: resolved.message };
  const draft = resolved.draft;
  if (draft.status !== "draft") {
    return {
      ok: false,
      reason: "already_decided",
      message: `Draft ${draft.id} is already ${draft.status}. Nothing changed.`,
      draft,
    };
  }

  const statement = confirmedStatement(singleLine(input.statement ?? "", "statement"));
  if (!statement) {
    return { ok: false, reason: "invalid", message: "The new wording is empty.", draft };
  }
  if (HAS_CONFIRM_RE.test(statement)) {
    return {
      ok: false,
      reason: "invalid",
      message: "Write the new wording without a [CONFIRM] marker; the draft keeps it.",
      draft,
    };
  }
  if (statement.length > MAX_STATEMENT) {
    return {
      ok: false,
      reason: "invalid",
      message: `The new wording is ${statement.length} chars; keep it under ${MAX_STATEMENT}.`,
      draft,
    };
  }

  const reworded: FactDraft = { ...draft, statement: `${statement} [CONFIRM]` };
  const before = renderDraft(draft);
  const after = renderDraft(reworded);
  await writeDraft(root, reworded);
  return {
    ok: true,
    draft: reworded,
    diff: unifiedDiff(before, after, { oldLabel: draft.path, newLabel: draft.path }),
  };
}

export async function rejectDraft(
  root: string,
  input: { id?: string; n?: number; reason?: string; now?: Date },
): Promise<{ ok: boolean; reason?: string; message?: string; draft?: FactDraft; diff?: string }> {
  const resolved = await resolveDraftRef(root, { id: input.id, n: input.n });
  if (!resolved.ok) {
    return { ok: false, reason: "not_found", message: resolved.message };
  }
  const draft = resolved.draft;
  if (draft.status !== "draft") {
    return {
      ok: false,
      reason: "already_decided",
      message: `Draft ${draft.id} is already ${draft.status}. Nothing changed.`,
      draft,
    };
  }
  const rejected: FactDraft = {
    ...draft,
    status: "rejected",
    decided: stamp(input.now),
    reason: input.reason ? singleLine(input.reason, "reason") : undefined,
  };
  const before = renderDraft(draft);
  const after = renderDraft(rejected);
  await writeDraft(root, rejected);
  return {
    ok: true,
    draft: rejected,
    diff: unifiedDiff(before, after, { oldLabel: draft.path, newLabel: draft.path }),
  };
}
