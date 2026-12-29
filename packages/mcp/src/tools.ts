import {
  buildBriefFromDir,
  evalDraftAgainstDir,
  listBrainFiles,
  loadBrainInputFromDir,
  readBrainFile,
  searchBrainWithClaims,
  validateBrainDir,
  type EvalCheck,
} from "@agentkbase/core";
import { resolveBrainDir } from "./resolve-root.js";
import {
  confirmDraft,
  countPendingDrafts,
  listDrafts,
  recordListing,
  proposeFact,
  rejectDraft,
  rewordDraft,
  type DraftStatus,
} from "./drafts.js";

export type ToolTextResult = {
  content: [{ type: "text"; text: string }];
  isError?: boolean;
};

function ok(text: string): ToolTextResult {
  return { content: [{ type: "text", text }] };
}

function fail(err: unknown): ToolTextResult {
  const text = err instanceof Error ? err.message : "Unknown error";
  return { content: [{ type: "text", text }], isError: true };
}

export async function brainBrief(args: { dir?: string }): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    return ok(await buildBriefFromDir(root));
  } catch (err) {
    return fail(err);
  }
}

export async function brainValidate(args: { dir?: string }): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const result = await validateBrainDir(root);
    let pendingDrafts = 0;
    try {
      pendingDrafts = await countPendingDrafts(root);
    } catch {
      pendingDrafts = 0;
    }
    return ok(
      JSON.stringify(
        {
          dir: root,
          ok: result.ok,
          status: result.status,
          openQuestions: result.openQuestions,
          pendingDrafts,
          issues: result.issues,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    return fail(err);
  }
}

export async function brainList(args: { dir?: string }): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const files = await listBrainFiles(root);
    return ok(JSON.stringify({ dir: root, files }, null, 2));
  } catch (err) {
    return fail(err);
  }
}

export async function brainRead(args: { dir?: string; path: string }): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const text = await readBrainFile(root, args.path);
    return ok(text);
  } catch (err) {
    return fail(err);
  }
}

export async function brainSearch(args: { dir?: string; query: string }): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const result = await searchBrainWithClaims(root, args.query);
    return ok(JSON.stringify({ dir: root, ...result }, null, 2));
  } catch (err) {
    return fail(err);
  }
}

export async function brainEval(args: {
  dir?: string;
  draft?: string;
  path?: string;
  article?: string;
  checks?: string;
}): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const draft = args.draft?.trim()
      ? args.draft
      : args.path
        ? await readBrainFile(root, args.path)
        : "";
    if (!draft.trim()) {
      return fail(new Error("Pass draft text or a path under brain/."));
    }
    const allowed: EvalCheck[] = ["offer", "proof", "title", "sources", "cta", "all"];
    const checks = allowed.includes(args.checks as EvalCheck)
      ? (args.checks as EvalCheck)
      : "offer";
    const result = await evalDraftAgainstDir(root, {
      draft,
      checks,
      article: args.article,
    });
    return ok(JSON.stringify({ dir: result.dir, ok: result.ok, issues: result.issues }, null, 2));
  } catch (err) {
    return fail(err);
  }
}

export async function brainOpenQuestions(args: { dir?: string }): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const input = await loadBrainInputFromDir(root);
    const questions = input.openQuestions
      .map((question) => question.trim())
      .filter((question) => question.length > 0 && question !== "[CONFIRM]");
    return ok(JSON.stringify({ dir: root, questions }, null, 2));
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------------
// Write tools. Registered only when the server was started with the write flag.
// ---------------------------------------------------------------------------

function draftView(draft: { id: string; status: string; created: string; origin: string; target: string; category: string; statement: string; quote: string; path: string; approvedBy?: string; factId?: string }) {
  return {
    id: draft.id,
    status: draft.status,
    created: draft.created,
    origin: draft.origin,
    target: draft.target,
    category: draft.category,
    statement: draft.statement,
    quote: draft.quote,
    path: draft.path,
    approvedBy: draft.approvedBy,
    factId: draft.factId,
  };
}

export async function brainProposeFact(args: {
  dir?: string;
  statement: string;
  quote: string;
  source: string;
  category: string;
  origin?: string;
  target?: string;
}): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const result = await proposeFact(root, {
      statement: args.statement,
      quote: args.quote,
      source: args.source,
      category: args.category,
      origin: args.origin,
      target: args.target,
    });
    return ok(
      JSON.stringify(
        {
          dir: root,
          ok: true,
          draft: draftView(result.draft),
          warnings: result.warnings,
          diff: result.diff,
          next: "Show the draft to the owner. After their explicit yes, call brain_confirm_draft with this id (or its number after brain_list_drafts).",
        },
        null,
        2,
      ),
    );
  } catch (err) {
    return fail(err);
  }
}

export async function brainListDrafts(args: {
  dir?: string;
  status?: string;
}): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const allowed: DraftStatus[] = ["draft", "confirmed", "rejected"];
    const status = allowed.includes(args.status as DraftStatus)
      ? (args.status as DraftStatus)
      : "draft";
    const drafts = await listDrafts(root, { status });
    const numbered = status === "draft";
    if (numbered) await recordListing(root, drafts);
    return ok(
      JSON.stringify(
        {
          dir: root,
          status,
          count: drafts.length,
          note: numbered
            ? "The numbers are the ones a person uses: ver N, ok N, no N, cambia N <texto nuevo>. They refer to this listing."
            : "Only pending drafts are numbered; these are for the record.",
          drafts: drafts.map((draft, index) => ({
            ...(numbered ? { n: index + 1 } : {}),
            ...draftView(draft),
          })),
        },
        null,
        2,
      ),
    );
  } catch (err) {
    return fail(err);
  }
}

export async function brainConfirmDraft(args: {
  dir?: string;
  id?: string;
  n?: number;
  approvedBy: string;
  statement?: string;
  dryRun?: boolean;
}): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const result = await confirmDraft(root, {
      id: args.id,
      n: args.n,
      approvedBy: args.approvedBy,
      statement: args.statement,
      dryRun: args.dryRun,
    });
    if (!result.ok) {
      return ok(
        JSON.stringify(
          {
            dir: root,
            ok: false,
            reason: result.reason,
            message: result.message,
            draft: result.draft ? draftView(result.draft) : undefined,
            existing: result.existing,
            issues: result.issues,
            warnings: result.warnings,
          },
          null,
          2,
        ),
      );
    }
    return ok(
      JSON.stringify(
        {
          dir: root,
          ok: true,
          dryRun: result.dryRun,
          fact: result.fact,
          draft: draftView(result.draft),
          why: {
            from: result.draft.origin,
            source: result.fact.source,
            quote: result.fact.quote,
            approvedBy: result.draft.approvedBy,
            note: "The fact was written with confidence: confirmed and status: active because a person said yes. Nothing was committed: the change is in the working tree for the owner to commit.",
          },
          validation: result.validation,
          warnings: result.warnings,
          diff: result.diff,
          draftDiff: result.draftDiff,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    return fail(err);
  }
}

export async function brainRewordDraft(args: {
  dir?: string;
  id?: string;
  n?: number;
  statement: string;
}): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const result = await rewordDraft(root, { id: args.id, n: args.n, statement: args.statement });
    if (!result.ok) {
      return ok(
        JSON.stringify(
          {
            dir: root,
            ok: false,
            reason: result.reason,
            message: result.message,
            draft: result.draft ? draftView(result.draft) : undefined,
          },
          null,
          2,
        ),
      );
    }
    return ok(
      JSON.stringify(
        {
          dir: root,
          ok: true,
          draft: draftView(result.draft),
          note: "Only the draft changed. Nothing was written to brain/facts/.",
          diff: result.diff,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    return fail(err);
  }
}

export async function brainRejectDraft(args: {
  dir?: string;
  id?: string;
  n?: number;
  reason?: string;
}): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const result = await rejectDraft(root, { id: args.id, n: args.n, reason: args.reason });
    if (!result.ok) {
      return ok(
        JSON.stringify(
          {
            dir: root,
            ok: false,
            reason: result.reason,
            message: result.message,
            draft: result.draft ? draftView(result.draft) : undefined,
          },
          null,
          2,
        ),
      );
    }
    return ok(
      JSON.stringify(
        {
          dir: root,
          ok: true,
          draft: result.draft ? draftView(result.draft) : undefined,
          note: "The draft is marked rejected and kept for the record. Nothing was written to brain/facts/.",
          diff: result.diff,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    return fail(err);
  }
}
