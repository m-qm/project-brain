import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkProposal } from "../dist/capture.js";

async function brain(files) {
  const root = await mkdtemp(join(tmpdir(), "agentkbase-capture-"));
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    await mkdir(join(full, ".."), { recursive: true });
    await writeFile(full, content, "utf8");
  }
  return root;
}

test("a quote in the file the source names is checked", async () => {
  const root = await brain({
    "docs/offer.md": "# Offer\n\nThe studio lamp is 180 euros, quoted after a call.\n",
    "packages/core/src/ask.ts": "export const queueStaysOutside = 'The queue stays outside brain/.';\n",
  });

  const prose = await checkProposal(root, {
    source: "docs/offer.md",
    quote: "quoted after a call",
  });
  assert.deepEqual(prose, { checked: true, file: "docs/offer.md" });

  const code = await checkProposal(root, {
    source: "packages/core/src/ask.ts",
    quote: "The queue stays outside brain/.",
  });
  assert.deepEqual(code, { checked: true, file: "packages/core/src/ask.ts" });
});

test("a code line that looks like a record field still counts as content", async () => {
  const root = await brain({
    "packages/core/src/tuning.ts": "export const settings = {\n  boost: 1.3,\n};\n",
  });
  const result = await checkProposal(root, {
    source: "packages/core/src/tuning.ts",
    quote: "boost: 1.3",
  });
  assert.equal(result.checked, true, "metadata stripping only applies to facts files");
});

test("a quote the file does not contain is a wrong quote, not a pending fact", async () => {
  const root = await brain({ "docs/offer.md": "# Offer\n\nThe studio lamp is 180 euros.\n" });
  const result = await checkProposal(root, { source: "docs/offer.md", quote: "free for the first ten shops" });
  assert.equal(result.checked, false);
  assert.equal(result.reason, "quote-not-found");
  assert.match(result.message, /not in docs\/offer\.md/);
});

test("a source with no file behind it can only be confirmed by a person", async () => {
  const root = await brain({});
  const ref = await checkProposal(root, { source: "telegram:2026-12-29T10:00", quote: "te lo cotizo tras la llamada" });
  assert.equal(ref.checked, false);
  assert.equal(ref.reason, "no-file");

  const missing = await checkProposal(root, { source: "docs/plan.md", quote: "launch on the first of March" });
  assert.equal(missing.checked, false);
  assert.equal(missing.reason, "file-missing");
});
