#!/usr/bin/env node
/**
 * Golden set for this repo's own brain: questions about the system, half of them
 * answerable from `brain/facts/system.md` and half about things the brain does not
 * contain, where the right behaviour is to say it does not know.
 *
 * It runs the same path a Cursor agent uses (`brain ask`): retrieval over the
 * claims index plus the gate. No model is called, so the result is reproducible
 * and costs nothing.
 *
 *   pnpm eval:system
 *   node scripts/eval-system-brain.mjs --json
 *   node scripts/eval-system-brain.mjs --strict    # exit 1 on a miss, for CI
 *
 * It does not fail the run by default, on purpose. The number is the point: a
 * golden set that is red is a baseline to read, not a build to break. Part of
 * what it measures is the brain's own content (open questions nobody has
 * answered yet), and that moves by answering questions, not by changing code.
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { askFromDir } from "../packages/core/dist/ask.js";
import { searchBrainWithClaims } from "../packages/core/dist/claims.js";
import { listBrainFiles, readBrainFile } from "../packages/core/dist/brain-files.js";
import { parseFactRecordsFromMarkdown } from "../packages/core/dist/fact-format.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const golden = JSON.parse(await readFile(join(root, "brain/evals/system-golden.json"), "utf8"));
const asJson = process.argv.includes("--json");
const strict = process.argv.includes("--strict");

const factIds = new Set();
for (const path of await listBrainFiles(root)) {
  if (!path.startsWith("brain/facts/")) continue;
  const text = await readBrainFile(root, path);
  for (const record of parseFactRecordsFromMarkdown(path, text).records) factIds.add(record.id);
}

const rows = [];

for (const item of golden.answerable) {
  if (item.fact && !factIds.has(item.fact)) {
    rows.push({
      kind: "answerable",
      q: item.q,
      expect: `${item.fact}: ${item.contains}`,
      got: `skipped: ${item.fact} is not in this brain`,
      retrieval: "not measured",
      ok: true,
      skipped: true,
    });
    continue;
  }
  const result = await askFromDir(root, item.q);
  const search = await searchBrainWithClaims(root, item.q);
  const answered = result.decision === "pass";
  const rightFact = result.evidence.some((line) => line.text.includes(item.contains));
  const topClaim = search.claims[0];
  const retrievalRight = Boolean(topClaim && topClaim.text.includes(item.contains));
  rows.push({
    kind: "answerable",
    q: item.q,
    expect: `${item.fact}: ${item.contains}`,
    got: answered
      ? rightFact
        ? "answered from the expected fact"
        : `answered from ${result.evidence.map((line) => `${line.path}:${line.line}`).join(", ") || "nothing"}`
      : `asked a person (${result.gaps.map((gap) => gap.code).join(", ")})`,
    retrieval: retrievalRight ? "right fact first" : "wrong or no fact first",
    ok: answered && rightFact,
  });
}

for (const item of golden.unanswerable) {
  const result = await askFromDir(root, item.q);
  const search = await searchBrainWithClaims(root, item.q);
  const refused = result.decision === "ask_human";
  rows.push({
    kind: "unanswerable",
    q: item.q,
    expect: "say it does not know",
    got: refused ? `asked a person (${result.gaps.map((gap) => gap.code).join(", ")})` : "answered anyway",
    retrieval: search.retrieval.action === "ask_human" ? "no confident claim" : "confident claim",
    ok: refused,
  });
}

const answerable = rows.filter((row) => row.kind === "answerable" && !row.skipped);
const unanswerable = rows.filter((row) => row.kind === "unanswerable");
const skipped = rows.filter((row) => row.skipped);
const answeredRight = answerable.filter((row) => row.ok).length;
const refusedRight = unanswerable.filter((row) => row.ok).length;
const retrievalRight = answerable.filter((row) => row.retrieval === "right fact first").length;
const summary = {
  answerable: { correct: answeredRight, total: answerable.length },
  unanswerable: { refused: refusedRight, total: unanswerable.length },
  retrieval: { rightFactFirst: retrievalRight, total: answerable.length },
  skipped: skipped.map((row) => row.q),
  failed: rows.filter((row) => !row.ok).map((row) => row.q),
};

if (asJson) {
  console.log(JSON.stringify({ ...summary, rows }, null, 2));
} else {
  for (const row of rows) {
    console.log(`${row.skipped ? "SKIP" : row.ok ? "PASS" : "FAIL"}  ${row.q}`);
    console.log(`      expected: ${row.expect}`);
    console.log(`      got:      ${row.got}`);
    console.log(`      retrieval: ${row.retrieval}`);
  }
  console.log("");
  console.log(`Answered right: ${answeredRight}/${answerable.length}`);
  console.log(`Refused when it could not know: ${refusedRight}/${unanswerable.length}`);
  console.log(`Retrieval put the expected fact first: ${retrievalRight}/${answerable.length}`);
  if (skipped.length > 0) {
    console.log(`Skipped: ${skipped.length} (their fact is not in this brain yet)`);
  }
  if (summary.failed.length > 0) {
    console.log("");
    console.log("Misses are a baseline, not a build failure. Part of them is content: an open");
    console.log("question in brain/open-questions.md that overlaps a question sends it to a person.");
  }
}

if (strict && summary.failed.length > 0) process.exitCode = 1;
