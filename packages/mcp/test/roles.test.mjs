import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  brainBrief,
  brainConfirmDraft,
  brainList,
  brainListDrafts,
  brainListRoles,
  brainProposeFact,
  brainRejectDraft,
  brainRewordDraft,
  brainSearch,
  brainSetRole,
  brainValidate,
} from "../dist/tools.js";

const serverPath = fileURLToPath(new URL("../dist/index.js", import.meta.url));

async function makeBrain() {
  const root = await mkdtemp(join(tmpdir(), "agentkbase-roles-mcp-"));
  await mkdir(join(root, "brain/facts"), { recursive: true });
  await mkdir(join(root, "docs"), { recursive: true });
  await writeFile(join(root, "brain/AGENTS.md"), "# Agent instructions\n\nRead the facts before you write anything.\n");
  await writeFile(join(root, "brain/open-questions.md"), "# Open questions\n\n* (none yet — add items the agent must not guess)\n");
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
    ].join("\n"),
  );
  await writeFile(join(root, "docs/offer.md"), "# Offer\n\nThe studio lamp is 180 euros, quoted after a call.\n");
  return root;
}

async function writeRoles(root, rows) {
  const lines = [
    "# Who can do what",
    "",
    "| identity | role | note |",
    "| --- | --- | --- |",
    ...rows.map((row) => `| ${row[0]} | ${row[1]} | ${row[2] ?? ""} |`),
    "",
  ];
  await writeFile(join(root, "brain/access.md"), lines.join("\n"));
}

const proposal = {
  statement: "The studio lamp is 180 euros, quoted after a call.",
  quote: "The studio lamp is 180 euros, quoted after a call.",
  source: "docs/offer.md",
  category: "pricing",
};

function json(result) {
  assert.equal(result.isError, undefined, result.content[0].text);
  return JSON.parse(result.content[0].text);
}

async function as(identity, fn) {
  const previous = process.env.BRAIN_ACTOR;
  if (identity === undefined) delete process.env.BRAIN_ACTOR;
  else process.env.BRAIN_ACTOR = identity;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.BRAIN_ACTOR;
    else process.env.BRAIN_ACTOR = previous;
  }
}

test("with no role table, the identity that started the server is the only owner", async () => {
  const root = await makeBrain();

  const roles = json(await brainListRoles({ dir: root }));
  assert.equal(roles.exists, false);
  assert.deepEqual(roles.you, { identity: "mcp:local", role: "owner", source: "default" });

  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));
  assert.equal(proposed.ok, true);
  assert.equal(proposed.you.role, "owner");

  const confirmed = json(await brainConfirmDraft({ dir: root, id: proposed.draft.id }));
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.fact.id, "F-0002");
  assert.match(await readFile(join(root, "brain/facts/project.md"), "utf8"), /id: F-0002/);

  const draft = await readFile(join(root, `brain/drafts/${proposed.draft.id}.md`), "utf8");
  assert.match(draft, /approved_by: mcp:local/, "who approved is the identity, not free text");
});

test("a reader reads but cannot propose, reword, confirm or reject", async () => {
  const root = await makeBrain();
  await writeRoles(root, [["telegram:601334941", "owner", "Mireia"], ["mcp:local", "reader", ""]]);

  const brief = await brainBrief({ dir: root });
  assert.equal(brief.isError, undefined);
  assert.match(brief.content[0].text, /Fixture Lamps/, "a reader still reads");

  const proposed = json(await brainProposeFact({ dir: root, ...proposal }));
  assert.equal(proposed.ok, false);
  assert.equal(proposed.reason, "forbidden");
  assert.equal(proposed.need, "editor");
  assert.deepEqual(proposed.you, { identity: "mcp:local", role: "reader", source: "table" });
  assert.match(proposed.message, /brain\/access\.md has no row for mcp:local, or gives it a lower role/);
});

test("an editor proposes and rewords, but never confirms or rejects", async () => {
  const root = await makeBrain();
  await writeRoles(root, [["telegram:601334941", "owner", "Mireia"], ["web:ana@example.com", "editor", "agency"]]);

  const proposed = await as("web:ana@example.com", () => brainProposeFact({ dir: root, ...proposal }));
  const draft = json(proposed);
  assert.equal(draft.ok, true);
  assert.equal(draft.you.role, "editor");

  const reworded = json(await as("web:ana@example.com", () => brainRewordDraft({ dir: root, id: draft.draft.id, statement: "The studio lamp costs 180 euros." })));
  assert.equal(reworded.ok, true);

  const confirmed = json(await as("web:ana@example.com", () => brainConfirmDraft({ dir: root, id: draft.draft.id })));
  assert.equal(confirmed.ok, false);
  assert.equal(confirmed.reason, "forbidden");
  assert.equal(confirmed.need, "owner");

  const rejected = json(await as("web:ana@example.com", () => brainRejectDraft({ dir: root, id: draft.draft.id })));
  assert.equal(rejected.ok, false);
  assert.equal(rejected.reason, "forbidden");

  const byOwner = json(await as("telegram:601334941", () => brainConfirmDraft({ dir: root, id: draft.draft.id })));
  assert.equal(byOwner.ok, true);
  const facts = await readFile(join(root, "brain/facts/project.md"), "utf8");
  assert.match(facts, /The studio lamp costs 180 euros\./);
  assert.match(await readFile(join(root, `brain/drafts/${draft.draft.id}.md`), "utf8"), /approved_by: telegram:601334941/);
});

test("only an owner changes the table, and the change is a diff a person can commit", async () => {
  const root = await makeBrain();
  await writeRoles(root, [["telegram:601334941", "owner", "Mireia"]]);

  const denied = json(await as("web:ana@example.com", () => brainSetRole({ dir: root, identity: "web:ana@example.com", role: "owner" })));
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, "forbidden");

  const added = json(
    await as("telegram:601334941", () =>
      brainSetRole({ dir: root, identity: "web:ana@example.com", role: "editor", note: "agency" }),
    ),
  );
  assert.equal(added.ok, true);
  assert.equal(added.changed, true);
  assert.match(added.diff, /^\+\| web:ana@example\.com +\| editor +\| agency \|$/m);

  const roles = json(await as("telegram:601334941", () => brainListRoles({ dir: root })));
  assert.equal(roles.rows.length, 2);
  assert.deepEqual(roles.problems, []);

  const table = await readFile(join(root, "brain/access.md"), "utf8");
  assert.match(table, /web:ana@example\.com\s+\| editor/);

  const again = json(await as("telegram:601334941", () => brainSetRole({ dir: root, identity: "web:ana@example.com", role: "editor", note: "agency" })));
  assert.equal(again.changed, false);
});

test("the last owner cannot be demoted or removed", async () => {
  const root = await makeBrain();
  await writeRoles(root, [["telegram:601334941", "owner", "Mireia"]]);

  const demote = json(await as("telegram:601334941", () => brainSetRole({ dir: root, identity: "telegram:601334941", role: "reader" })));
  assert.equal(demote.ok, false);
  assert.match(demote.message, /no owner/);

  const remove = json(await as("telegram:601334941", () => brainSetRole({ dir: root, identity: "telegram:601334941", remove: true })));
  assert.equal(remove.ok, false);
  assert.match(remove.message, /no owner/);
});

test("a broken row is reported and treated as a reader", async () => {
  const root = await makeBrain();
  await writeRoles(root, [["Mireia", "owner", "no scheme"], ["telegram:601334941", "king", "not a role"]]);

  const roles = json(await brainListRoles({ dir: root }));
  assert.equal(roles.rows.length, 0);
  assert.equal(roles.problems.length, 2);

  const proposed = json(await as("telegram:601334941", () => brainProposeFact({ dir: root, ...proposal })));
  assert.equal(proposed.ok, false);
  assert.equal(proposed.reason, "forbidden");
});

test("the role table is not knowledge", async () => {
  const root = await makeBrain();
  await writeRoles(root, [["telegram:601334941", "owner", "Mireia"]]);

  const validation = json(await brainValidate({ dir: root }));
  assert.equal(validation.ok, true);
  assert.equal(validation.status, "ready");

  const files = json(await brainList({ dir: root }));
  assert.equal(files.files.includes("brain/access.md"), false);

  const search = json(await brainSearch({ dir: root, query: "601334941" }));
  assert.equal(search.hits.length, 0);
});

test("a table with both rows: both are owners, and anyone else is a reader", async () => {
  const root = await makeBrain();
  await writeRoles(root, [
    ["telegram:000000000", "owner", "the owner"],
    ["mcp:local", "owner", "the machine that runs the MCP"],
  ]);

  const byTelegram = json(await as("telegram:000000000", () => brainListRoles({ dir: root })));
  assert.deepEqual(byTelegram.you, { identity: "telegram:000000000", role: "owner", source: "table" });

  const byMachine = json(await as(undefined, () => brainListRoles({ dir: root })));
  assert.deepEqual(byMachine.you, { identity: "mcp:local", role: "owner", source: "table" });
  assert.equal(byMachine.rows.length, 2);

  const proposed = json(await as(undefined, () => brainProposeFact({ dir: root, ...proposal })));
  assert.equal(proposed.ok, true, "the machine that runs the MCP keeps the writing it had");
  const confirmed = json(await as("telegram:000000000", () => brainConfirmDraft({ dir: root, id: proposed.draft.id })));
  assert.equal(confirmed.ok, true, "and the owner on Telegram can confirm");
  assert.match(await readFile(join(root, `brain/drafts/${proposed.draft.id}.md`), "utf8"), /approved_by: telegram:000000000/);

  // No BRAIN_ACTOR is not "no identity": it is the local machine, mcp:local,
  // which the table lists as an owner. A stranger is an identity with no row.
  for (const stranger of ["telegram:999", "web:nobody@example.com"]) {
    const other = json(await as(stranger, () => brainListRoles({ dir: root })));
    assert.equal(other.you.role, "reader", `${stranger} must fall to reader`);
    const attempt = json(await as(stranger, () => brainProposeFact({ dir: root, ...proposal })));
    assert.equal(attempt.ok, false);
    assert.equal(attempt.reason, "forbidden");
  }
});

test("the identity comes from the process, and a reader there cannot write", async () => {
  const root = await makeBrain();
  await writeRoles(root, [["telegram:601334941", "editor", "Mireia"], ["mcp:local", "owner", ""]]);
  const env = { ...process.env, BRAIN_DIR: root, BRAIN_WRITE: "1", BRAIN_ACTOR: "telegram:601334941" };
  delete env.LANGFUSE_PUBLIC_KEY;
  delete env.LANGFUSE_SECRET_KEY;
  delete env.LANGFUSE_TRACE_CONTENT;

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    cwd: root,
    env,
    stderr: "pipe",
  });
  const client = new Client({ name: "agentkbase-roles-test", version: "0.0.0" });
  await client.connect(transport);
  try {
    const proposed = await client.callTool({ name: "brain_propose_fact", arguments: { ...proposal } });
    const draft = JSON.parse(proposed.content.find((block) => block.type === "text").text);
    assert.equal(draft.ok, true);
    assert.deepEqual(draft.you, { identity: "telegram:601334941", role: "editor", source: "table" });

    const confirmed = await client.callTool({ name: "brain_confirm_draft", arguments: { id: draft.draft.id } });
    const denied = JSON.parse(confirmed.content.find((block) => block.type === "text").text);
    assert.equal(denied.ok, false);
    assert.equal(denied.reason, "forbidden");
    assert.equal(denied.need, "owner");

    const listing = await client.callTool({ name: "brain_list_drafts", arguments: {} });
    assert.equal(JSON.parse(listing.content.find((block) => block.type === "text").text).count, 1);
  } finally {
    await client.close();
  }
});
