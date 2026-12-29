#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { FACT_CATEGORIES, ROLES } from "@agentkbase/core";
import { observeTool } from "@agentkbase/core/observe";
import {
  brainBrief,
  brainConfirmDraft,
  brainEval,
  brainList,
  brainListDrafts,
  brainListRoles,
  brainOpenQuestions,
  brainProposeFact,
  brainRead,
  brainRejectDraft,
  brainRewordDraft,
  brainSetRole,
  brainSearch,
  brainValidate,
} from "./tools.js";
import { writeEnabled } from "./write-flag.js";

const server = new McpServer({
  name: "agentkbase",
  version: "0.2.0",
});

const readOnly: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/** Writes files but never destroys them: nothing is overwritten or deleted. */
const writesDrafts: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const dirField = z
  .string()
  .optional()
  .describe(
    "Repo root that contains brain/. Defaults to BRAIN_DIR, then the process working directory. Walks up to 8 parent directories until brain/AGENTS.md exists.",
  );

server.registerTool(
  "brain_brief",
  {
    title: "Brain brief",
    description:
      "Return the token-bounded Agent KBase context pack (AGENTS.md, project facts, open questions, and a story index). Same text as `brain brief`. Read-only.",
    inputSchema: { dir: dirField },
    annotations: readOnly,
  },
  async (args, extra) => observeTool("brain_brief", args, extra._meta, () => brainBrief(args)),
);

server.registerTool(
  "brain_validate",
  {
    title: "Validate brain",
    description:
      "Check the brain: required files, leftover placeholders, sample data, mission, open [CONFIRM] items. Returns JSON `{ dir, ok, status, openQuestions, issues }` where status is failed, draft or ready. Read-only. Same checks as `brain validate`.",
    inputSchema: { dir: dirField },
    annotations: readOnly,
  },
  async (args, extra) => observeTool("brain_validate", args, extra._meta, () => brainValidate(args)),
);

server.registerTool(
  "brain_list",
  {
    title: "List brain files",
    description:
      "List markdown files under brain/. Returns JSON `{ dir, files }`. Symlinks that resolve outside brain/ are omitted. Read-only.",
    inputSchema: { dir: dirField },
    annotations: readOnly,
  },
  async (args, extra) => observeTool("brain_list", args, extra._meta, () => brainList(args)),
);

server.registerTool(
  "brain_read",
  {
    title: "Read brain file",
    description:
      "Read one file under brain/. Paths that escape brain/, including via symlink, are rejected. Read-only.",
    inputSchema: {
      dir: dirField,
      path: z
        .string()
        .describe("File under brain/, for example brain/facts/project.md or facts/project.md."),
    },
    annotations: readOnly,
  },
  async (args, extra) => observeTool("brain_read", args, extra._meta, () => brainRead(args)),
);

server.registerTool(
  "brain_search",
  {
    title: "Search brain",
    description:
      "Search brain/: ranked claims from brain/facts/ and open-questions first, then substring hits elsewhere. Returns JSON `{ dir, query, claims, hits, truncated }` with path, line, status. At most 50 hits. Read-only.",
    inputSchema: {
      dir: dirField,
      query: z.string().describe("Substring to find. Matching is case-insensitive."),
    },
    annotations: readOnly,
  },
  async (args, extra) => observeTool("brain_search", args, extra._meta, () => brainSearch(args)),
);

server.registerTool(
  "brain_eval",
  {
    title: "Eval draft against facts",
    description:
      "Check draft text against brain/facts. Default check is invented prices. Does not write brain/ and does not publish. Returns JSON `{ dir, ok, issues }`. Read-only. Same checks as `brain eval`.",
    inputSchema: {
      dir: dirField,
      draft: z.string().optional().describe("Draft text to check."),
      path: z
        .string()
        .optional()
        .describe("Optional file under brain/ to check instead of draft text."),
      article: z
        .string()
        .optional()
        .describe("Published article text. When set, draft is treated as a LinkedIn caption."),
      checks: z
        .string()
        .optional()
        .describe("offer (default), proof, title, sources, cta, or all."),
    },
    annotations: readOnly,
  },
  async (args, extra) =>
    observeTool("brain_eval", args, extra._meta, () => brainEval(args)),
);

server.registerTool(
  "brain_open_questions",
  {
    title: "Open questions",
    description:
      "List open questions from brain/open-questions.md. Returns JSON `{ dir, questions }`. Read-only. Do not treat these as facts.",
    inputSchema: { dir: dirField },
    annotations: readOnly,
  },
  async (args, extra) =>
    observeTool("brain_open_questions", args, extra._meta, () => brainOpenQuestions(args)),
);

// ---------------------------------------------------------------------------
// Write tools. Off unless the server is started with BRAIN_WRITE=1 or --write,
// so an MCP started without the flag is exactly the read-only server it was.
// ---------------------------------------------------------------------------

const draftRefFields = {
  id: z
    .string()
    .optional()
    .describe("Draft id, for example D-20261229T161500-ab12. Takes precedence over n."),
  n: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("The draft's number in the last brain_list_drafts listing, as a person types it."),
};

if (writeEnabled()) {
  server.registerTool(
    "brain_propose_fact",
    {
      title: "Propose a fact",
      description:
        "Propose one fact for the brain. Never writes brain/facts/: the proposal lands in brain/drafts/ with the [CONFIRM] marker, the exact words it came from and the file it came from. Nothing becomes knowledge until a person confirms it with brain_confirm_draft. Returns JSON `{ dir, draft, warnings, diff }`.",
      inputSchema: {
        dir: dirField,
        statement: z
          .string()
          .describe(
            "The one sentence an agent may repeat, written as the fact (not as a question). [CONFIRM] is added for you.",
          ),
        quote: z
          .string()
          .describe(
            "The exact words from the source that support the statement (6-400 chars, one line). A person will check them.",
          ),
        source: z
          .string()
          .describe(
            "Where those words live: a brain/ or docs/ path, optionally with #anchor (brain/facts/project.md#mission), or a ref such as telegram:2026-12-29T10:00, email:<message-id>, call:2026-12-10.",
          ),
        category: z
          .enum([...FACT_CATEGORIES] as [string, ...string[]])
          .describe("What kind of fact this is."),
        origin: z
          .string()
          .optional()
          .describe(
            "The file or conversation the proposal came from, when that is not the source. Defaults to source.",
          ),
        target: z
          .string()
          .optional()
          .describe("Facts file to write to on confirmation. Defaults to brain/facts/project.md."),
      },
      annotations: writesDrafts,
    },
    async (args, extra) =>
      observeTool("brain_propose_fact", args, extra._meta, () => brainProposeFact(args)),
  );

  server.registerTool(
    "brain_list_drafts",
    {
      title: "List drafts",
      description:
        "List the pending drafts, numbered from 1. The numbers are the ones a person types: ver N, ok N, no N, cambia N <texto nuevo>, and a new listing renumbers. Each draft says `checked`: true when the quote was found in the file the source names, false when nothing could check it. Returns JSON `{ dir, status, count, drafts[] }`.",
      inputSchema: {
        dir: dirField,
        status: z
          .enum(["draft", "confirmed", "rejected"])
          .optional()
          .describe("Which drafts to list. Default draft (pending). Only pending drafts are numbered."),
        checked: z
          .boolean()
          .optional()
          .describe(
            "true lists the drafts whose quote was found in the file the source names; false the ones nothing could check.",
          ),
      },
      annotations: readOnly,
    },
    async (args, extra) =>
      observeTool("brain_list_drafts", args, extra._meta, () => brainListDrafts(args)),
  );

  server.registerTool(
    "brain_confirm_draft",
    {
      title: "Confirm a draft into a fact",
      description:
        "Turn one draft into a fact, and only after the owner's explicit yes. Only an owner can call it: the caller's identity comes from the process (BRAIN_ACTOR) and is recorded as who approved, so it is never free text. Validates with the same validator as `brain validate`, refuses a statement the brain already holds, never edits an existing fact, and returns a diff of what changed. Writes the file and stops: it does not run git or commit. Use dryRun first to show the owner the diff.",
      inputSchema: {
        dir: dirField,
        ...draftRefFields,
        statement: z
          .string()
          .optional()
          .describe("The confirmed wording, when the owner changed it. Defaults to the draft's."),
        dryRun: z
          .boolean()
          .optional()
          .describe("Return the diff and the record that would be written, without writing."),
      },
      annotations: writesDrafts,
    },
    async (args, extra) =>
      observeTool("brain_confirm_draft", args, extra._meta, () => brainConfirmDraft(args)),
  );

  server.registerTool(
    "brain_reword_draft",
    {
      title: "Reword a draft",
      description:
        "Replace the wording of a pending draft (cambia N <texto nuevo>) and show it again. Only the draft changes; nothing is written to brain/facts/.",
      inputSchema: {
        dir: dirField,
        ...draftRefFields,
        statement: z.string().describe("The new wording. The [CONFIRM] marker stays on the draft."),
      },
      annotations: writesDrafts,
    },
    async (args, extra) =>
      observeTool("brain_reword_draft", args, extra._meta, () => brainRewordDraft(args)),
  );

  server.registerTool(
    "brain_list_roles",
    {
      title: "List roles",
      description:
        "Show the role table (brain/access.md): who is reader, editor or owner, and which role the caller has. No row, or no identity, is a reader. Returns JSON `{ dir, exists, rows, problems, you }`. Read-only.",
      inputSchema: { dir: dirField },
      annotations: readOnly,
    },
    async (args, extra) => observeTool("brain_list_roles", args, extra._meta, () => brainListRoles(args)),
  );

  server.registerTool(
    "brain_set_role",
    {
      title: "Give or remove a role",
      description:
        "Add, change or remove one row of the role table. Owner only. The table is a file in the brain, so the change is a diff to review and a commit. Refuses to leave the brain with no owner. Returns JSON `{ dir, ok, changed, rows, diff }`.",
      inputSchema: {
        dir: dirField,
        identity: z
          .string()
          .describe("Who, as the transport identifies them: telegram:601334941, web:someone@example.com, mcp:local."),
        role: z
          .enum([...ROLES] as [string, ...string[]])
          .optional()
          .describe("reader, editor or owner. Leave out when removing."),
        note: z.string().optional().describe("A name or reason a person can read."),
        remove: z.boolean().optional().describe("Remove this identity's row."),
      },
      annotations: writesDrafts,
    },
    async (args, extra) => observeTool("brain_set_role", args, extra._meta, () => brainSetRole(args)),
  );

  server.registerTool(
    "brain_reject_draft",
    {
      title: "Drop a draft",
      description:
        "Drop a pending draft (no N). It is marked rejected and kept for the record; nothing is written to brain/facts/.",
      inputSchema: {
        dir: dirField,
        ...draftRefFields,
        reason: z.string().optional().describe("Why it was dropped, in the owner's words."),
      },
      annotations: writesDrafts,
    },
    async (args, extra) =>
      observeTool("brain_reject_draft", args, extra._meta, () => brainRejectDraft(args)),
  );
}

const transport = new StdioServerTransport();
await server.connect(transport);
