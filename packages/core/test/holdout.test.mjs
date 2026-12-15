import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { buildClaimsIndex, searchBrainWithClaims, searchClaims, searchClaimsLegacy } from "../dist/claims.js";
import { askFromDir } from "../dist/ask.js";
import { evalRetrieval } from "../dist/retrieval-eval.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const holdout = JSON.parse(
  readFileSync(fileURLToPath(new URL("./fixtures/holdout/queries.json", import.meta.url)), "utf8"),
);
const keys = (hits) => hits.map((h) => `${h.path}:${h.line}`);

test("holdout: report retrieval quality and gate behavior (no tuning on this set)", async () => {
  const claims = await buildClaimsIndex(repoRoot);
  const before = await evalRetrieval(holdout.answerable, (q) => keys(searchClaimsLegacy(claims, q)));
  const after = await evalRetrieval(holdout.answerable, (q) => keys(searchClaims(claims, q)));

  let answered = 0;
  let askedForAnswerable = 0;
  for (const g of holdout.answerable) {
    const r = await searchBrainWithClaims(repoRoot, g.query);
    if (r.retrieval.action === "answer") answered += 1;
    else askedForAnswerable += 1;
  }
  let heldUnanswerable = 0;
  for (const q of holdout.unanswerable) {
    const r = await searchBrainWithClaims(repoRoot, q);
    if (r.retrieval.action === "ask_human") heldUnanswerable += 1;
  }
  let askHeld = 0;
  for (const q of holdout.unanswerable) {
    const a = await askFromDir(repoRoot, q);
    if (a.decision === "ask_human") askHeld += 1;
  }
  const report = {
    queries: holdout.answerable.length,
    legacy: before,
    bm25: after,
    gate: {
      answerableAnswered: `${answered}/${holdout.answerable.length}`,
      answerableWronglyHeld: askedForAnswerable,
      unanswerableHeldBySearch: `${heldUnanswerable}/${holdout.unanswerable.length}`,
      unanswerableHeldByAsk: `${askHeld}/${holdout.unanswerable.length}`,
    },
  };
  console.log("HOLDOUT " + JSON.stringify(report));
  // Decided before running: BM25 is not worse than legacy.
  assert.ok(after.recallAt[5] >= before.recallAt[5]);
  assert.ok(after.mrr >= before.mrr);
  // Regression guards set AFTER the first run, to the measured level (not goals):
  // known limit, "what is the company revenue" is answered because "company" alone reaches coverage 0.5.
  assert.ok(heldUnanswerable >= 3, `held ${heldUnanswerable}/4 unanswerable`);
  assert.ok(askHeld >= 3, `ask held ${askHeld}/4 unanswerable`);
  assert.ok(askedForAnswerable <= 1, `${askedForAnswerable} answerable questions wrongly held`);
});
