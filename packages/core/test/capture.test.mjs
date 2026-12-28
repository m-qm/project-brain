import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { captureFacts, listPendingFacts, promoteFact } from "../dist/capture.js";
import { validateFactFormatInDir } from "../dist/fact-format.js";
import { searchBrainFiles } from "../dist/brain-files.js";

const CODE = `export function run(): number {\n  const value = 1;\n  return value;\n}\n`;
const TODAY = "2026-12-28";

const FACTS = `# Project facts — Test

## Ground truth

* The product is in beta.
`;

async function repo(extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), "capture-"));
  await mkdir(join(dir, "brain/facts"), { recursive: true });
  await mkdir(join(dir, "brain/_inbox"), { recursive: true });
  await mkdir(join(dir, "packages/core/src"), { recursive: true });
  await writeFile(join(dir, "brain/facts/project.md"), FACTS, "utf8");
  await writeFile(join(dir, "packages/core/src/run.ts"), CODE, "utf8");
  for (const [rel, text] of Object.entries(extra)) {
    await mkdir(join(dir, rel, ".."), { recursive: true });
    await writeFile(join(dir, rel), text, "utf8");
  }
  return dir;
}

const verified = {
  statement: "The run function returns the constant value one.",
  source: "packages/core/src/run.ts",
  quote: "const value = 1;",
  category: "product",
};

const pending = {
  statement: "Setup is quoted after a start call, never published as a price.",
  source: "telegram:2026-12-28T09:47",
  quote: "te lo cotizo tras la llamada",
  category: "pricing",
  owner: "mireia",
};

test("a quote that is in the cited file enters brain/facts/ without approval", async () => {
  const dir = await repo();
  const report = await captureFacts(dir, [verified], { now: new Date(`${TODAY}T10:00:00Z`) });
  assert.equal(report.ok, true);
  assert.equal(report.outcomes[0].kind, "written");
  assert.equal(report.outcomes[0].tier, "verified");

  const facts = await readFile(join(dir, "brain/facts/project.md"), "utf8");
  assert.match(facts, /The run function returns the constant value one\./);
  assert.match(facts, /confidence: confirmed/);
  assert.match(facts, /source: packages\/core\/src\/run\.ts/);
  assert.match(facts, /date: 2026-12-28/);
  assert.doesNotMatch(facts, /\[CONFIRM\]/);

  const check = await validateFactFormatInDir(dir, { today: TODAY });
  assert.deepEqual(check.issues.filter((i) => i.level === "error"), []);
  assert.equal(check.pending.length, 0);
});

test("capturing the same fact again is skipped, not rewritten", async () => {
  const dir = await repo();
  await captureFacts(dir, [verified], { now: new Date(`${TODAY}T10:00:00Z`) });
  const second = await captureFacts(dir, [verified], { now: new Date(`${TODAY}T10:01:00Z`) });
  assert.equal(second.outcomes[0].kind, "duplicate");
  assert.match(second.outcomes[0].reason ?? "", /brain\/facts\/project\.md/);
  const facts = await readFile(join(dir, "brain/facts/project.md"), "utf8");
  assert.equal(facts.match(/The run function returns/g)?.length, 1);
});

test("a fact nobody can check waits in the inbox, marked and with its owner", async () => {
  const dir = await repo();
  const report = await captureFacts(dir, [pending], { now: new Date(`${TODAY}T10:00:00Z`) });
  assert.equal(report.ok, true);
  assert.equal(report.outcomes[0].kind, "pending");
  assert.equal(report.outcomes[0].path, "brain/_inbox/pending.md");

  const inbox = await readFile(join(dir, "brain/_inbox/pending.md"), "utf8");
  assert.match(inbox, /\[CONFIRM\] Setup is quoted/);
  assert.match(inbox, /confidence: confirm/);
  assert.match(inbox, /owner: mireia/);

  const listed = await listPendingFacts(dir);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].owner, "mireia");

  const check = await validateFactFormatInDir(dir, { today: TODAY });
  assert.deepEqual(check.issues.filter((i) => i.level === "error"), []);
  assert.equal(check.pending.length, 1);
});

test("an unverifiable fact with no owner is refused", async () => {
  const dir = await repo();
  const report = await captureFacts(dir, [{ ...pending, owner: undefined }]);
  assert.equal(report.ok, false);
  assert.equal(report.outcomes[0].kind, "invalid");
  assert.match(report.outcomes[0].reason ?? "", /needs an owner/);
});

test("a quote that is not in the cited file is refused, not parked", async () => {
  const dir = await repo();
  const report = await captureFacts(dir, [
    { ...verified, quote: "the function returns a random number", owner: "mireia" },
  ]);
  assert.equal(report.ok, false);
  assert.equal(report.outcomes[0].kind, "invalid");
  assert.match(report.outcomes[0].reason ?? "", /the quote is not in packages\/core\/src\/run\.ts/);
  const listed = await listPendingFacts(dir);
  assert.equal(listed.length, 0);
});

test("a source file that does not exist needs an owner and then waits", async () => {
  const dir = await repo();
  const report = await captureFacts(dir, [
    { ...verified, source: "packages/core/src/gone.ts", owner: "mireia" },
  ]);
  assert.equal(report.outcomes[0].kind, "pending");
  const check = await validateFactFormatInDir(dir, { today: TODAY });
  assert.deepEqual(check.issues.filter((i) => i.level === "error"), []);
});

test("search never answers from the inbox", async () => {
  const dir = await repo();
  await captureFacts(dir, [pending]);
  const hits = await searchBrainFiles(dir, "cotizo");
  assert.equal(hits.hits.length, 0);
});

test("promote moves a pending fact into brain/facts/ and records who approved it", async () => {
  const dir = await repo();
  await captureFacts(dir, [pending], { now: new Date(`${TODAY}T10:00:00Z`) });
  const [record] = await listPendingFacts(dir);

  const result = await promoteFact(dir, { id: record.id, by: "mireia", now: new Date(`${TODAY}T11:00:00Z`) });
  assert.equal(result.path, "brain/facts/project.md");
  assert.equal(result.record.confidence, "confirmed");
  assert.equal(result.record.owner, "mireia");

  const facts = await readFile(join(dir, "brain/facts/project.md"), "utf8");
  assert.match(facts, /Setup is quoted after a start call/);
  assert.doesNotMatch(facts, /\[CONFIRM\]/);

  const remaining = await readFile(join(dir, "brain/_inbox/pending.md"), "utf8");
  assert.doesNotMatch(remaining, /Setup is quoted/);
  assert.equal((await listPendingFacts(dir)).length, 0);

  const check = await validateFactFormatInDir(dir, { today: TODAY });
  assert.deepEqual(check.issues.filter((i) => i.level === "error"), []);
  assert.equal(check.pending.length, 0);
  assert.equal(check.records.length, 1);
});

test("an inbox record that claims to be confirmed is an error", async () => {
  const dir = await repo();
  await writeFile(
    join(dir, "brain/_inbox/pending.md"),
    `# Pending facts

- Setup costs 900 euros a month.

  id: F-0007
  date: 2026-12-01
  category: pricing
  confidence: confirmed
  status: active
  source: telegram:2026-12-01T09:00
  quote: "900 euros"
  owner: mireia
`,
    "utf8",
  );
  const check = await validateFactFormatInDir(dir, { today: TODAY });
  assert.ok(check.issues.some((i) => i.level === "error" && /waits for approval/.test(i.message)));
});

test("a fact with a scheme source and no owner is an error", async () => {
  const dir = await repo();
  await writeFile(
    join(dir, "brain/facts/pricing.md"),
    `# Pricing

- Setup is quoted after a start call.

  id: F-0008
  date: 2026-12-01
  category: pricing
  confidence: confirmed
  status: active
  source: telegram:2026-12-01T09:00
  quote: "te lo cotizo tras la llamada"
`,
    "utf8",
  );
  const check = await validateFactFormatInDir(dir, { today: TODAY });
  assert.ok(
    check.issues.some((i) => i.level === "error" && /names its `owner`/.test(i.message)),
    JSON.stringify(check.issues),
  );
});
