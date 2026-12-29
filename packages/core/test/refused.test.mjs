import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildClaimsIndex, searchBrainWithClaims } from "../dist/claims.js";
import { listBrainFiles } from "../dist/brain-files.js";
import { readRefusalTexts, recordRefusal, REFUSED_REL } from "../dist/refused.js";

const REFUSED_LINE = "The studio lamp costs 40 euros for friends and family.";

async function brainWithRefusal() {
  const dir = await mkdtemp(join(tmpdir(), "agentkbase-refused-"));
  await mkdir(join(dir, "brain/facts"), { recursive: true });
  await writeFile(join(dir, "brain/AGENTS.md"), "# Agent instructions\n\nRead the facts.\n");
  await writeFile(
    join(dir, "brain/open-questions.md"),
    "# Open questions\n\n* (none yet — add items the agent must not guess)\n",
  );
  await writeFile(
    join(dir, "brain/facts/project.md"),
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
    ].join("\n"),
  );
  await recordRefusal(dir, REFUSED_LINE);
  return dir;
}

test("a refused draft stays on disk, where a person and the ask loop can read it", async () => {
  const dir = await brainWithRefusal();
  const raw = await readFile(join(dir, REFUSED_REL), "utf8");
  assert.match(raw, /The studio lamp costs 40 euros/);
  assert.deepEqual(await readRefusalTexts(dir), [REFUSED_LINE]);
});

test("a refused draft is not a claim", async () => {
  const dir = await brainWithRefusal();
  const claims = await buildClaimsIndex(dir);
  assert.equal(
    claims.some((claim) => claim.text.includes("40 euros")),
    false,
    "the log of what the owner said no to must not come back as something the brain says",
  );
});

test("brain_search does not answer with a refused draft", async () => {
  const dir = await brainWithRefusal();
  const result = await searchBrainWithClaims(dir, "how much is the lamp for friends and family");
  const everything = JSON.stringify(result);
  assert.equal(
    everything.includes("40 euros"),
    false,
    `a refused draft leaked into the search: ${everything.slice(0, 400)}`,
  );
});

test("the refusal log is not listed as a brain file", async () => {
  const dir = await brainWithRefusal();
  const files = await listBrainFiles(dir);
  assert.equal(files.includes(REFUSED_REL), false);
  assert.ok(files.includes("brain/facts/project.md"));
});
