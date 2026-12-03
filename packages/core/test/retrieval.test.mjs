import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  buildClaimsIndex,
  searchBrainWithClaims,
  searchClaims,
  searchClaimsLegacy,
} from "../dist/claims.js";
import { rewriteQuery, rewriteQueryWith } from "../dist/query-rewrite.js";
import { evalRetrieval } from "../dist/retrieval-eval.js";

const dir = fileURLToPath(new URL("./fixtures/golden-brain/", import.meta.url));
const golden = JSON.parse(readFileSync(`${dir}golden-queries.json`, "utf8"));
const unanswerable = JSON.parse(readFileSync(`${dir}unanswerable-queries.json`, "utf8"));

const keys = (hits) => hits.map((h) => `${h.path}:${h.line}`);

test("rewrite normalizes, drops stopwords and expands synonyms", () => {
  const r = rewriteQuery("¿Cuánto cuesta la instalación?");
  assert.ok(r.terms.includes("cuesta"));
  assert.ok(!r.terms.includes("la"));
  assert.ok(r.expansions.includes("price"));
  assert.equal(r.source, "synonyms");
});

test("rewriter failure falls back to the plain rewrite", async () => {
  const plain = rewriteQuery("refund policy");
  const out = await rewriteQueryWith("refund policy", async () => {
    throw new Error("no key");
  });
  assert.deepEqual(out, plain);
  const added = await rewriteQueryWith("refund policy", async () => ["money back"]);
  assert.equal(added.source, "rewriter");
  assert.ok(added.expansions.includes("money"));
});

test("golden set: BM25 + rewrite is not worse than legacy, with a floor", async () => {
  const claims = await buildClaimsIndex(dir);
  const before = await evalRetrieval(golden, (q) => keys(searchClaimsLegacy(claims, q)));
  const after = await evalRetrieval(golden, (q) => keys(searchClaims(claims, q)));
  console.log("legacy", JSON.stringify(before));
  console.log("bm25  ", JSON.stringify(after));
  assert.ok(after.recallAt[3] >= before.recallAt[3]);
  assert.ok(after.mrr >= before.mrr);
  assert.ok(after.recallAt[3] >= 0.8, `recall@3 ${after.recallAt[3]}; misses: ${after.misses.join(" | ")}`);
});

test("confidence gate: answerable queries are high, unanswerable ones route to ask_human", async () => {
  for (const g of golden) {
    const r = await searchBrainWithClaims(dir, g.query);
    assert.notEqual(r.retrieval.level, "none", g.query);
  }
  for (const q of unanswerable) {
    const r = await searchBrainWithClaims(dir, q);
    assert.equal(r.retrieval.action, "ask_human", `${q} -> ${JSON.stringify(r.retrieval)}`);
  }
  const ok = await searchBrainWithClaims(dir, "is the MCP server read only");
  assert.equal(ok.retrieval.action, "answer");
});

test("askFromDir routes a fact question with no covering claim to a person", async () => {
  const { askFromDir } = await import("../dist/ask.js");
  const covered = await askFromDir(dir, "Is the MCP server read only?");
  assert.equal(covered.retrieval?.action, "answer");
  const missing = await askFromDir(dir, "what database does it use");
  assert.equal(missing.decision, "ask_human");
  assert.equal(missing.retrieval?.action, "ask_human");
  assert.ok(missing.gaps.some((g) => g.code === "low_retrieval" || g.code === "uncovered"));
});
