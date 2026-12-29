import { readFile, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  ROLES,
  ROLES_FILE,
  applyRoleChange,
  buildBriefFromDir,
  canConfirm,
  canManageRoles,
  canPropose,
  evalDraftAgainstDir,
  listBrainFiles,
  loadBrainInputFromDir,
  readBrainFile,
  readRoleTable,
  renderRoleTable,
  resolveRole,
  searchBrainWithClaims,
  validateBrainDir,
  writeRoleTable,
  type EvalCheck,
  type Role,
  type RoleTable,
} from "@agentkbase/core";
import { resolveBrainDir } from "./resolve-root.js";
import { processIdentity } from "./actor.js";
import {
  confirmDraft,
  countPendingDrafts,
  listDrafts,
  proposeFact,
  recordListing,
  rejectDraft,
  rewordDraft,
  type DraftStatus,
} from "./drafts.js";
import { unifiedDiff } from "./diff.js";

function isInsidePath(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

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
// Roles. The table lives in the brain (brain/access.md) and the identity comes
// from the process (BRAIN_ACTOR), never from a tool argument, so a model cannot
// grant itself a role by asking.
// ---------------------------------------------------------------------------

export type Actor = {
  identity: string;
  role: Role;
  source: "table" | "default";
  table: RoleTable | null;
};

export async function actorFor(root: string): Promise<Actor> {
  const identity = processIdentity();
  const table = await readRoleTable(root);
  const resolved = resolveRole(table, identity, processIdentity());
  return { identity: resolved.identity, role: resolved.role, source: resolved.source, table };
}

function actorView(actor: Actor) {
  return { identity: actor.identity, role: actor.role, source: actor.source };
}

function denied(root: string, actor: Actor, need: "editor" | "owner"): ToolTextResult {
  const why = actor.table
    ? `brain/access.md has no row for ${actor.identity}, or gives it a lower role.`
    : `This brain has no role table (brain/access.md). Without one, only the identity that started the server (${processIdentity()}) is an owner.`;
  return ok(
    JSON.stringify(
      {
        dir: root,
        ok: false,
        reason: "forbidden",
        need,
        message: `You are ${actor.identity} with role ${actor.role}. This needs ${need}. ${why}`,
        you: actorView(actor),
      },
      null,
      2,
    ),
  );
}

function draftView(draft: {
  id: string;
  status: string;
  created: string;
  origin: string;
  target: string;
  category: string;
  statement: string;
  quote: string;
  path: string;
  checked: boolean;
  proposedBy?: string;
  approvedBy?: string;
  factId?: string;
}) {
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
    checked: draft.checked,
    proposedBy: draft.proposedBy,
    approvedBy: draft.approvedBy,
    factId: draft.factId,
  };
}

async function rolesText(root: string): Promise<string> {
  try {
    return await readFile(join(root, ROLES_FILE), "utf8");
  } catch {
    return "";
  }
}

/** `brain/access.md` must stay inside `brain/`, including through a symlink. */
async function rolesFileWritable(root: string): Promise<string | null> {
  const brain = await realpath(resolve(root, "brain")).catch(() => null);
  if (!brain) return "No brain/ directory to write the role table into.";
  try {
    const real = await realpath(resolve(root, ROLES_FILE));
    if (!isInsidePath(brain, real)) return "brain/access.md resolves outside brain/; refusing to write it.";
  } catch {
    // The file does not exist yet, which is the normal first write.
  }
  return null;
}

export async function brainListRoles(args: { dir?: string }): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const actor = await actorFor(root);
    return ok(
      JSON.stringify(
        {
          dir: root,
          table: actor.table ? actor.table.path : null,
          exists: Boolean(actor.table),
          roles: ROLES,
          rows: actor.table?.rows ?? [],
          problems: actor.table?.problems ?? [],
          you: actorView(actor),
          note: actor.table
            ? "No row, or no identity, is a reader."
            : `No table yet: ${processIdentity()} is the only owner. Add a row with brain_set_role.`,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    return fail(err);
  }
}

export async function brainSetRole(args: {
  dir?: string;
  identity: string;
  role?: string;
  note?: string;
  remove?: boolean;
}): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const actor = await actorFor(root);
    if (!canManageRoles(actor.role)) return denied(root, actor, "owner");

    const problem = await rolesFileWritable(root);
    if (problem) {
      return ok(JSON.stringify({ dir: root, ok: false, reason: "invalid", message: problem }, null, 2));
    }

    const before = actor.table?.rows ?? [];
    const result = applyRoleChange(before, {
      identity: args.identity,
      role: args.role as Role | undefined,
      note: args.note,
      remove: args.remove,
    });
    if ("error" in result) {
      return ok(
        JSON.stringify({ dir: root, ok: false, reason: "invalid", message: result.error, you: actorView(actor) }, null, 2),
      );
    }
    if (!result.changed) {
      return ok(
        JSON.stringify(
          {
            dir: root,
            ok: true,
            changed: false,
            rows: result.rows,
            you: actorView(actor),
            note: "That row already says this. Nothing was written.",
          },
          null,
          2,
        ),
      );
    }

    const beforeText = await rolesText(root);
    const afterText = renderRoleTable(result.rows);
    await writeRoleTable(root, result.rows);
    return ok(
      JSON.stringify(
        {
          dir: root,
          ok: true,
          changed: true,
          rows: result.rows,
          you: actorView(actor),
          diff: unifiedDiff(beforeText, afterText, { oldLabel: ROLES_FILE, newLabel: ROLES_FILE }),
          note: "The table is a file in the brain: commit it so the change is in the history.",
        },
        null,
        2,
      ),
    );
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------------
// Write tools. Registered only when the server was started with the write flag.
// ---------------------------------------------------------------------------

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
    const actor = await actorFor(root);
    if (!canPropose(actor.role)) return denied(root, actor, "editor");

    const result = await proposeFact(root, {
      statement: args.statement,
      quote: args.quote,
      source: args.source,
      category: args.category,
      origin: args.origin,
      target: args.target,
      proposedBy: actor.identity,
    });
    return ok(
      JSON.stringify(
        {
          dir: root,
          ok: true,
          you: actorView(actor),
          draft: draftView(result.draft),
          warnings: result.warnings,
          diff: result.diff,
          next: "Show the draft to the owner. After their explicit yes, an owner calls brain_confirm_draft with this id (or its number after brain_list_drafts).",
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
  checked?: boolean;
}): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const allowed: DraftStatus[] = ["draft", "confirmed", "rejected"];
    const status = allowed.includes(args.status as DraftStatus)
      ? (args.status as DraftStatus)
      : "draft";
    const all = await listDrafts(root, { status });
    const drafts =
      typeof args.checked === "boolean"
        ? all.filter((draft) => draft.checked === args.checked)
        : all;
    const numbered = status === "draft";
    if (numbered) await recordListing(root, drafts);
    return ok(
      JSON.stringify(
        {
          dir: root,
          status,
          count: drafts.length,
          note: numbered
            ? "The numbers are the ones a person uses: ver N, ok N, no N, cambia N <texto nuevo>. They refer to this listing. checked: true means the quote was found in the file the source names; either way an owner confirms."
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
  statement?: string;
  dryRun?: boolean;
}): Promise<ToolTextResult> {
  try {
    const root = await resolveBrainDir(args.dir);
    const actor = await actorFor(root);
    if (!canConfirm(actor.role)) return denied(root, actor, "owner");

    const result = await confirmDraft(root, {
      id: args.id,
      n: args.n,
      approvedBy: actor.identity,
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
            you: actorView(actor),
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
          you: actorView(actor),
          fact: result.fact,
          draft: draftView(result.draft),
          why: {
            from: result.draft.origin,
            source: result.fact.source,
            quote: result.fact.quote,
            approvedBy: result.draft.approvedBy,
            checked: result.draft.checked
              ? `the quote was found in ${result.fact.source}, so the brain checked it`
              : "nothing could check the quote; the owner took it on their own word",
            note: "The fact was written with confidence: confirmed and status: active because an owner confirmed it. Nothing was committed: the change is in the working tree for the owner to commit.",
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
    const actor = await actorFor(root);
    if (!canPropose(actor.role)) return denied(root, actor, "editor");

    const result = await rewordDraft(root, { id: args.id, n: args.n, statement: args.statement });
    if (!result.ok) {
      return ok(
        JSON.stringify(
          {
            dir: root,
            ok: false,
            reason: result.reason,
            message: result.message,
            you: actorView(actor),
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
          you: actorView(actor),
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
    const actor = await actorFor(root);
    if (!canConfirm(actor.role)) return denied(root, actor, "owner");

    const result = await rejectDraft(root, { id: args.id, n: args.n, reason: args.reason });
    if (!result.ok) {
      return ok(
        JSON.stringify(
          {
            dir: root,
            ok: false,
            reason: result.reason,
            message: result.message,
            you: actorView(actor),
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
          you: actorView(actor),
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
