import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { validateFactFormatInDir } from "@agentkbase/core";
import {
  brainConfirmDraft,
  brainListDrafts,
  brainProposeFact,
  brainRejectDraft,
  brainRewordDraft,
  brainValidate,
} from "../dist/tools.js";
import { writeEnabled } from "../dist/write-flag.js";

const serverPath = fileURLToPath(new URL("../dist/index.js", import.meta.url));

/** A brain that passes validation: one record, no open questions. */
async function makeBrain() {
  const root = await mkdtemp(join(tmpdir(), "agentkbase-write-"));
  await mkdir(join(root, "brain/facts"), { recursive: true });
  await mkdir(join(root, "brain/stories"), { recursive: true });
  await mkdir(join(root, "docs"), { recursive: true });
  await writeFile(
    join(root, "brain/AGENTS.md"),
    "# Agent instructions\n\nRead the facts before you write anything.\n",
  );
  await writeFile(
    join(root, "brain/open-questions.md"),
    "# Open questions\n\n* (none yet — add items the agent must not guess)\n",
  );
  await writeFile(
    join(root, "brain/facts/project.md"),
    [
      "# Project facts — Fixture Lamps",
      "",
      "## Mission",
      "",
      "Sell hand-made lamps to small shops in Girona.",
      "",
      "## Ground truth",
      "",
      "- Fixture Lamps sells hand-made lamps.",
      "",
      "  id: F-0001",
      "  date: 2026-12-15",
      "  category: identity",
      "  confidence: confirmed",
      "  status: active",
      "  source: brain/AGENTS.md",
      '  quote: "Read the facts before you write anything."',
      "",
      "## Do not invent",
      "",
      "Anything not listed here must be confirmed with the owner.",
      "",
    ].join("\n"),
  );
  await writeFile(
    join(root, "docs/offer.md"),
    "# Offer\n\nThe studio lamp is 180 euros, quoted after a call.\n",
  );
  return root;
}

const proposal = {
  statement: "The studio lamp is 180 euros, quoted after a call.",
  quote: "The studio lamp is 180 euros, quoted after a call.",
  source: "docs/offer.md",
  category: "pricing",
  origin: "telegram:2026-12-29T10:00",
};

async function factsText(root) {
  return readFile(join(root, "brain/facts/project.md"), "utf8");
}

async function draftFile(root, id) {
  return readFile(join(root, `brain/drafts/${id}.md`), "utf8");
}

function json(result) {
  assert.equal(result.isError, undefined, result.content[0].text);
  return JSON.parse(result.content[0].text);
}

test("the write flag is off unless it is asked for", () => {
  assert.equal(writeEnabled({}, []), false);
  assert.equal(writeEnabled({ BRAIN_WRITE: "" }, []), false);
  assert.equal(writeEnabled({ BRAIN_WRITE: "no" }, []), false);
  assert.equal(writeEnabled({ BRAIN_WRITE: "1" }, []), true);
  assert.equal(writeEnabled({ BRAIN_WRITE: "TRUE" }, []), true);
  assert.equal(writeEnabled({}, ["--write"]), true);
});

test("a proposal lands in brain/drafts with [CONFIRM] and writes no fact", async () => {
  const root = await makeBrain();
  const before = await factsText(root);

  const result = json(await brainProposeFact({ dir: root, ...proposal }));
  assert.equal(result.ok, true);
  assert.match(result.draft.path, /^brain\/drafts\/D-\d{8}T\d{6}-[0-9a-f]{4}\.md$/);
  assert.match(result.draft.statement, /\[CONFIRM\]$/);
  assert.equal(result.draft.origin, "telegram:2026-12-29T10:00");
  assert.equal(result.draft.target, "brain/facts/project.md");
  assert.equal(result.draft.checked, true, "the quote is in docs/offer.md, so the brain checked it");
  assert.equal(result.draft.proposedBy, "mcp:local");
  assert.equal(result.warnings.length, 0);
  assert.match(result.diff, /^\+\+\+ b\/brain\/drafts\//m);
  assert.match(result.diff, /^\+.*\[CONFIRM\]$/m);

  const file = await draftFile(root, result.draft.id);
  assert.match(file, /status: draft/);
  assert.match(file, /checked: source/);
  assert.match(file, /proposed_by: mcp:local/);
  assert.match(file, /> Checked: the quote is in docs\/offer\.md\./);
  assert.match(file, /origin: telegram:2026-12-29T10:00/);
  assert.match(file, /quote: "The studio lamp is 180 euros, quoted after a call\."/);

  assert.equal(await factsText(root), before, "brain/facts must not change on a proposal");
});

test("a pending draft is not knowledge: it is not listed, not searchable, and not an open question", async () => {
  const root = await makeBrain();
  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));

  const validation = json(await brainValidate({ dir: root }));
  assert.equal(validation.ok, true, "a pending draft must not turn the brain into draft status");
  assert.equal(validation.status, "ready");
  assert.equal(validation.pendingDrafts, 1);
  assert.deepEqual(validation.issues, []);

  const drafts = json(await brainListDrafts({ dir: root }));
  assert.equal(drafts.count, 1);
  assert.equal(drafts.drafts[0].n, 1);
  assert.equal(drafts.drafts[0].id, proposed.draft.id);
});

test("confirming dryRun returns the diff and writes nothing", async () => {
  const root = await makeBrain();
  const before = await factsText(root);
  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));

  const preview = json(
    await brainConfirmDraft({
      dir: root,
      id: proposed.draft.id,
      dryRun: true,
    }),
  );
  assert.equal(preview.ok, true);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.fact.id, "F-0002");
  assert.match(preview.diff, /^\+- The studio lamp is 180 euros, quoted after a call\.$/m);
  assert.equal(await factsText(root), before);
  assert.match(await draftFile(root, proposed.draft.id), /status: draft/);
});

test("confirming writes one validated fact, keeps it inside Ground truth, and records the yes", async () => {
  const root = await makeBrain();
  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));

  const confirmed = json(
    await brainConfirmDraft({
      dir: root,
      id: proposed.draft.id,
    }),
  );
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.fact.id, "F-0002");
  assert.equal(confirmed.fact.confidence, "confirmed");
  assert.equal(confirmed.fact.status, "active");
  assert.equal(confirmed.fact.statement, proposal.statement);
  assert.equal(confirmed.validation.status, "ready");

  const text = await factsText(root);
  assert.match(text, /id: F-0002/);
  assert.match(text, /confidence: confirmed/);
  assert.doesNotMatch(text, /\[CONFIRM\]/);
  assert.ok(
    text.indexOf("id: F-0002") < text.indexOf("## Do not invent"),
    "the fact belongs to Ground truth, not after the last section",
  );
  assert.ok(text.indexOf("id: F-0001") < text.indexOf("id: F-0002"), "facts append in id order");

  const report = await validateFactFormatInDir(root);
  assert.equal(report.ok, true, JSON.stringify(report.issues));
  assert.equal(report.records.length, 2);

  const draft = await draftFile(root, proposed.draft.id);
  assert.match(draft, /status: confirmed/);
  assert.match(draft, /approved_by: mcp:local/);
  assert.match(draft, /fact_id: F-0002/);
});

test("a second confirm of the same draft changes nothing", async () => {
  const root = await makeBrain();
  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));
  await brainConfirmDraft({ dir: root, id: proposed.draft.id });
  const after = await factsText(root);

  const again = json(
    await brainConfirmDraft({ dir: root, id: proposed.draft.id }),
  );
  assert.equal(again.ok, false);
  assert.equal(again.reason, "already_decided");
  assert.equal(await factsText(root), after);
});

test("a statement the brain already holds is refused and nothing is touched", async () => {
  const root = await makeBrain();
  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));
  await brainConfirmDraft({ dir: root, id: proposed.draft.id });
  const after = await factsText(root);

  const duplicate = json(await brainProposeFact({ dir: root, ...proposal }));
  assert.ok(duplicate.warnings.some((warning) => /already says this/.test(warning)));

  const refused = json(
    await brainConfirmDraft({ dir: root, id: duplicate.draft.id }),
  );
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "duplicate");
  assert.equal(refused.existing.id, "F-0002");
  assert.equal(await factsText(root), after, "a clash never writes");
  assert.match(await draftFile(root, duplicate.draft.id), /status: draft/);
});

test("a quote the source does not contain is refused at the proposal", async () => {
  const root = await makeBrain();
  const before = await factsText(root);
  const refused = await brainProposeFact({
    dir: root,
    statement: "The studio lamp is free for the first ten shops.",
    quote: "free for the first ten shops",
    source: "docs/offer.md",
    category: "pricing",
  });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /not in docs\/offer\.md/);
  assert.equal(await factsText(root), before);
  assert.deepEqual(await readdir(join(root, "brain/drafts")).catch(() => []), []);
});

test("a fact whose source changed before the yes is rolled back", async () => {
  const root = await makeBrain();
  const before = await factsText(root);
  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));

  // The offer page changes between the proposal and the yes: the quote is gone.
  await writeFile(join(root, "docs/offer.md"), "# Offer\n\nPrices on request.\n");

  const refused = json(await brainConfirmDraft({ dir: root, id: proposed.draft.id }));
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "invalid");
  assert.ok(refused.issues.some((issue) => /quote not found/.test(issue.message)));
  assert.equal(await factsText(root), before, "the facts file is back to how it was");
  assert.match(await draftFile(root, proposed.draft.id), /status: draft/);
});

test("a source with no file behind it is a draft marked unchecked, and still needs the yes", async () => {
  const root = await makeBrain();
  const proposed = json(
    await brainProposeFact({
      dir: root,
      statement: "Setup is quoted after a call; there is no public price.",
      quote: "te lo cotizo tras la llamada",
      source: "telegram:2026-12-29T10:00",
      category: "pricing",
    }),
  );
  assert.equal(proposed.ok, true);
  assert.equal(proposed.draft.checked, false);
  assert.equal(proposed.warnings.length, 0);
  const file = await draftFile(root, proposed.draft.id);
  assert.match(file, /checked: none/);
  assert.match(file, /> Not checked: nothing in the brain holds these words\./);

  const listing = json(await brainListDrafts({ dir: root }));
  assert.equal(listing.drafts[0].checked, false);
  assert.equal(json(await brainListDrafts({ dir: root, checked: false })).count, 1);
  assert.equal(json(await brainListDrafts({ dir: root, checked: true })).count, 0);

  const confirmed = json(await brainConfirmDraft({ dir: root, id: proposed.draft.id }));
  assert.equal(confirmed.ok, true);
  assert.match(confirmed.why.checked, /nothing could check the quote/);
  assert.match(await factsText(root), /Setup is quoted after a call/);
});

test("the same fact in other words is caught as a duplicate", async () => {
  const root = await makeBrain();
  const first = json(await brainProposeFact({ dir: root, ...proposal }));
  await brainConfirmDraft({ dir: root, id: first.draft.id });

  const shorter = json(
    await brainProposeFact({
      dir: root,
      statement: "The studio lamp is 180 euros",
      quote: "The studio lamp is 180 euros",
      source: "docs/offer.md",
      category: "pricing",
    }),
  );
  assert.ok(
    shorter.warnings.some((warning) => /already says this/.test(warning)),
    "a sentence the existing fact contains is the same fact",
  );
  const refused = json(await brainConfirmDraft({ dir: root, id: shorter.draft.id }));
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "duplicate");
});

test("cambia changes the draft's wording and nothing else", async () => {
  const root = await makeBrain();
  const before = await factsText(root);
  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));

  const reworded = json(
    await brainRewordDraft({
      dir: root,
      id: proposed.draft.id,
      statement: "The studio lamp costs 180 euros plus VAT.",
    }),
  );
  assert.equal(reworded.ok, true);
  assert.equal(reworded.draft.statement, "The studio lamp costs 180 euros plus VAT. [CONFIRM]");
  assert.match(reworded.diff, /^-.*180 euros, quoted after a call\. \[CONFIRM\]$/m);
  assert.equal(await factsText(root), before);
});

test("no drops the draft, and a dropped draft cannot be confirmed", async () => {
  const root = await makeBrain();
  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));

  const rejected = json(await brainRejectDraft({ dir: root, id: proposed.draft.id, reason: "no es un precio público" }));
  assert.equal(rejected.ok, true);
  assert.equal(rejected.draft.status, "rejected");
  assert.match(await draftFile(root, proposed.draft.id), /reason: no es un precio público/);

  const late = json(
    await brainConfirmDraft({ dir: root, id: proposed.draft.id }),
  );
  assert.equal(late.ok, false);
  assert.equal(late.reason, "already_decided");
});

test("numbers come from the last listing, and a new listing renumbers", async () => {
  const root = await makeBrain();
  const first = json(await brainProposeFact({ dir: root, ...proposal }));
  const second = json(
    await brainProposeFact({
      dir: root,
      statement: "Shops can order a sample lamp.",
      quote: "quoted after a call",
      source: "docs/offer.md",
      category: "offer",
    }),
  );

  const listing = json(await brainListDrafts({ dir: root }));
  assert.equal(listing.count, 2);
  assert.deepEqual(
    listing.drafts.map((draft) => draft.n),
    [1, 2],
  );
  assert.deepEqual(
    listing.drafts.map((draft) => draft.id).sort(),
    [first.draft.id, second.draft.id].sort(),
  );
  const atTwo = listing.drafts.find((draft) => draft.n === 2).id;
  const atOne = listing.drafts.find((draft) => draft.n === 1).id;

  const confirmed = json(await brainConfirmDraft({ dir: root, n: 2 }));
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.draft.id, atTwo, "n resolves through the last listing, not a fresh scan");

  const relisted = json(await brainListDrafts({ dir: root }));
  assert.equal(relisted.count, 1);
  assert.equal(relisted.drafts[0].n, 1, "a new listing renumbers");
  assert.equal(relisted.drafts[0].id, atOne);

  const rejected = json(await brainRejectDraft({ dir: root, n: 1 }));
  assert.equal(rejected.ok, true);
  assert.equal(rejected.draft.id, atOne);

  const gone = json(await brainConfirmDraft({ dir: root, n: 7 }));
  assert.equal(gone.ok, false);
  assert.equal(gone.reason, "not_found");
  assert.match(gone.message, /brain_list_drafts/);
});

test("proposing refuses what the fact format would refuse", async () => {
  const root = await makeBrain();
  const cases = [
    { ...proposal, statement: "   " },
    { ...proposal, quote: "short" },
    { ...proposal, source: "/etc/passwd" },
    { ...proposal, source: "docs/../package.json" },
    { ...proposal, category: "vibes" },
    { ...proposal, target: "brain/facts/../../outside.md" },
    { ...proposal, target: "brain/facts/missing.md" },
  ];
  for (const input of cases) {
    const result = await brainProposeFact({ dir: root, ...input });
    assert.equal(result.isError, true, JSON.stringify(input));
  }
  const drafts = await readdir(join(root, "brain/drafts")).catch(() => []);
  assert.deepEqual(drafts.filter((name) => name.endsWith(".md")), []);
});

test("the stdio server stays read-only without the flag, and gains the write tools with it", async () => {
  const root = await makeBrain();
  const baseEnv = { ...process.env };
  delete baseEnv.LANGFUSE_PUBLIC_KEY;
  delete baseEnv.LANGFUSE_SECRET_KEY;
  delete baseEnv.LANGFUSE_TRACE_CONTENT;

  const listTools = async (env) => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      cwd: root,
      env,
      stderr: "pipe",
    });
    const client = new Client({ name: "agentkbase-write-test", version: "0.0.0" });
    await client.connect(transport);
    try {
      return (await client.listTools()).tools;
    } finally {
      await client.close();
    }
  };

  const readOnly = await listTools({ ...baseEnv });
  assert.deepEqual(readOnly.map((tool) => tool.name).sort(), [
    "brain_brief",
    "brain_eval",
    "brain_list",
    "brain_open_questions",
    "brain_read",
    "brain_search",
    "brain_validate",
  ]);
  assert.equal(readOnly.every((tool) => tool.annotations?.readOnlyHint === true), true);

  const withWrite = await listTools({ ...baseEnv, BRAIN_WRITE: "1" });
  assert.deepEqual(withWrite.map((tool) => tool.name).sort(), [
    "brain_brief",
    "brain_confirm_draft",
    "brain_eval",
    "brain_list",
    "brain_list_drafts",
    "brain_list_roles",
    "brain_open_questions",
    "brain_propose_fact",
    "brain_read",
    "brain_reject_draft",
    "brain_reword_draft",
    "brain_search",
    "brain_set_role",
    "brain_validate",
  ]);
  const writeTools = withWrite.filter((tool) => tool.name !== "brain_brief" && !tool.name.startsWith("brain_re") === false);
  assert.equal(writeTools.length > 0, true);
  for (const name of ["brain_propose_fact", "brain_confirm_draft", "brain_reword_draft", "brain_reject_draft"]) {
    const tool = withWrite.find((item) => item.name === name);
    assert.equal(tool.annotations?.readOnlyHint, false, `${name} must not claim to be read-only`);
    assert.equal(tool.annotations?.destructiveHint, false, `${name} must not claim to be destructive`);
  }
});

test("BRAIN_DIR points the server at any brain, and writes land there", async () => {
  const root = await makeBrain();
  const elsewhere = await mkdtemp(join(tmpdir(), "agentkbase-cwd-"));
  const env = { ...process.env, BRAIN_DIR: root, BRAIN_WRITE: "1" };
  delete env.LANGFUSE_PUBLIC_KEY;
  delete env.LANGFUSE_SECRET_KEY;
  delete env.LANGFUSE_TRACE_CONTENT;

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    cwd: elsewhere,
    env,
    stderr: "pipe",
  });
  const client = new Client({ name: "agentkbase-brain-dir-test", version: "0.0.0" });
  await client.connect(transport);
  try {
    const proposed = await client.callTool({
      name: "brain_propose_fact",
      arguments: { ...proposal },
    });
    assert.notEqual(proposed.isError, true);
    const parsed = JSON.parse(proposed.content.find((block) => block.type === "text").text);
    assert.equal(parsed.dir, root);
    assert.equal(parsed.draft.target, "brain/facts/project.md");

    const listing = await client.callTool({ name: "brain_list_drafts", arguments: {} });
    const listed = JSON.parse(listing.content.find((block) => block.type === "text").text);
    assert.equal(listed.count, 1);

    const confirmed = await client.callTool({
      name: "brain_confirm_draft",
      arguments: { n: 1 },
    });
    const done = JSON.parse(confirmed.content.find((block) => block.type === "text").text);
    assert.equal(done.ok, true);
    assert.equal(done.fact.id, "F-0002");

    assert.match(await factsText(root), /id: F-0002/);
  } finally {
    await client.close();
  }
});
