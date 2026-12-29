import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { askFromDir } from "../dist/ask.js";

/**
 * An open question is a caveat, not a veto.
 *
 * When the brain has a fact that answers the question, an open question that
 * happens to share one word with it must not send the question to a person.
 * When the open question is about the same thing (two words in common), it must.
 */
async function brain({ facts, openQuestions }) {
  const dir = await mkdtemp(join(tmpdir(), "agentkbase-confirm-gate-"));
  await mkdir(join(dir, "brain/facts"), { recursive: true });
  await mkdir(join(dir, "brain/stories"), { recursive: true });
  await writeFile(join(dir, "brain/AGENTS.md"), "# Agent instructions\n\nRead the facts.\n");
  await writeFile(
    join(dir, "brain/open-questions.md"),
    `# Open questions\n\n${openQuestions.map((line) => `* [CONFIRM] ${line}`).join("\n")}\n`,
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
      ...facts.map((fact) => `- ${fact}`),
      "",
    ].join("\n"),
  );
  return dir;
}

const facts = [
  "The studio lamp is 180 euros, quoted after a call.",
  "The CLI runs from the repo root with pnpm brain validate --dir .",
];

test("an open question that shares one word does not block a fact that answers", async () => {
  const dir = await brain({
    facts,
    openQuestions: [
      "Whether the CLI gets a plugin API in 2027, which nobody has decided",
      "What the studio lamp costs a shop that orders ten at once",
    ],
  });
  const result = await askFromDir(dir, "How do I run the CLI from the repo root?");
  assert.equal(
    result.gaps.some((gap) => gap.code === "confirm"),
    false,
    `a shared word turned into a veto: ${JSON.stringify(result.gaps)}`,
  );
  assert.equal(result.decision, "pass");
});

test("an open question about the same thing still sends the question to a person", async () => {
  const dir = await brain({
    facts,
    openQuestions: ["What the studio lamp costs a shop that orders ten at once, with the studio lamp price list"],
  });
  const result = await askFromDir(dir, "What does the studio lamp cost for a shop ordering ten?");
  assert.equal(
    result.gaps.some((gap) => gap.code === "confirm"),
    true,
    `two shared words are the same subject: ${JSON.stringify(result.gaps)}`,
  );
  assert.equal(result.decision, "ask_human");
});

test("a question nothing answers is still held, whatever the open questions say", async () => {
  const dir = await brain({ facts, openQuestions: ["What the refund policy is for the kit"] });
  const result = await askFromDir(dir, "What is the refund policy for the kit?");
  assert.equal(result.decision, "ask_human");
});
