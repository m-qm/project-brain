import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * One door into brain/facts/.
 *
 * The rule is that nothing becomes knowledge without an owner's yes. That is
 * only true while exactly one function writes a fact, so this test fails when a
 * new module starts writing under brain/facts/. Adding a file here is a
 * decision: say why it is not a second door.
 */
const repo = fileURLToPath(new URL("../../../", import.meta.url));

const WRITE_CALL = /\b(writeFile|appendFile|createWriteStream|copyFile|rename)\s*\(/;

const ALLOWED = new Map([
  ["packages/mcp/src/drafts.ts", "confirmDraft: the one door, and only an owner reaches it"],
  ["packages/core/src/disk.ts", "scaffolding a new brain: the wizard writes the first facts"],
  ["packages/core/src/refused.ts", "the refusal log: a record of what was said no to, not a fact"],
]);

test("only the allowed modules write under brain/facts/", async () => {
  const offenders = [];
  for (const dir of ["packages/core/src", "packages/mcp/src"]) {
    for (const name of await readdir(join(repo, dir))) {
      if (!name.endsWith(".ts")) continue;
      const rel = `${dir}/${name}`;
      const text = await readFile(join(repo, rel), "utf8");
      if (!WRITE_CALL.test(text)) continue;
      if (!text.includes("brain/facts")) continue;
      offenders.push(rel);
    }
  }
  assert.deepEqual(
    offenders.sort(),
    [...ALLOWED.keys()].sort(),
    "a new writer under brain/facts/ needs a reason in this test",
  );
});

test("the only write into a facts file is the one inside confirmDraft", async () => {
  const text = await readFile(join(repo, "packages/mcp/src/drafts.ts"), "utf8");
  const calls = [...text.matchAll(/writeFile\(\s*targetPath/g)].map((match) => match.index ?? 0);
  assert.equal(calls.length, 2, "one write, and the rollback that puts the file back");
  const confirmAt = text.indexOf("export async function confirmDraft");
  assert.ok(confirmAt > 0);
  for (const at of calls) {
    assert.ok(at > confirmAt, "a facts write outside confirmDraft is a second door");
  }
});
