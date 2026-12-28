#!/usr/bin/env node
/**
 * Golden set for this repo's own brain: questions about the system, half of them answerable from
 * `brain/facts/system.md` and half about things the brain does not contain.
 *
 * It runs the same path a Cursor agent uses (`brain ask`): retrieval over the claims index plus the
 * confidence gate. No model is called, so the result is reproducible and costs nothing.
 *
 *   pnpm eval:system
 *   node scripts/eval-system-brain.mjs --json
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { askFromDir } from "../packages/core/dist/ask.js";
import { searchBrainWithClaims } from "../packages/core/dist/claims.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const golden = JSON.parse(await readFile(join(root, "brain/evals/system-golden.json"), "utf8"));
const asJson = process.argv.includes("--json");

const rows = [];

for (const item of golden.answerable) {
  const result = await askFromDir(root, item.q);
  const search = await searchBrainWithClaims(root, item.q);
  const answered = result.decision === "pass";
  const rightFact = result.evidence.some((line) => line.text.includes(item.contains));
  const topClaim = search.claims[0];
  const retrievalRight = Boolean(topClaim && topClaim.text.includes(item.contains));
  const ok = answered && rightFact;
  rows.push({
    kind: "answerable",
    q: item.q,
    expect: `${item.fact}: ${item.contains}`,
    got: answered
      ? rightFact
        ? `answered from the expected fact`
        : `answered from ${result.evidence.map((line) => `${line.path}:${line.line}`).join(", ") || "nothing"}`
      : `asked a person (${result.gaps.map((gap) => gap.code).join(", ")})`,
    retrieval: retrievalRight ? "right fact first" : "wrong or no fact first",
    ok,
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

const answerable = rows.filter((row) => row.kind === "answerable");
const unanswerable = rows.filter((row) => row.kind === "unanswerable");
const answeredRight = answerable.filter((row) => row.ok).length;
const refused = unanswerable.filter((row) => row.ok).length;
const retrievalRight = answerable.filter((row) => row.retrieval === "right fact first").length;
const summary = {
  answerable: { correct: answeredRight, total: answerable.length },
  unanswerable: { refused, total: unanswerable.length },
  retrieval: { rightFactFirst: retrievalRight, total: answerable.length },
  failed: rows.filter((row) => !row.ok).map((row) => row.q),
};

if (asJson) {
  console.log(JSON.stringify({ ...summary, rows }, null, 2));
} else {
  for (const row of rows) {
    console.log(`${row.ok ? "PASS" : "FAIL"}  ${row.q}`);
    console.log(`      expected: ${row.expect}`);
    console.log(`      got:      ${row.got}`);
    console.log(`      retrieval: ${row.retrieval}`);
  }
  console.log("");
  console.log(`Answered right: ${answeredRight}/${answerable.length}`);
  console.log(`Refused when it could not know: ${refused}/${unanswerable.length}`);
  console.log(`Retrieval put the expected fact first: ${retrievalRight}/${answerable.length}`);
}

if (summary.failed.length > 0) process.exitCode = 1;
