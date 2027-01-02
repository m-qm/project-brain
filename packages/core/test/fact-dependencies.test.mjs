import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  computeFactDependencyState,
  parseFactRecordsFromMarkdown,
  renderFactRecord,
  validateFactFormatInDir,
} from "../dist/fact-format.js";
import { parseClaimsFromMarkdown, searchClaims } from "../dist/claims.js";

const TODAY = "2026-12-15";

const SOURCE_MD = `# Project facts — Test

## Ground truth

* Web app: Next.js 15, Postgres, deployed on Vercel.
* Setup is quoted after a start call.
* The catalogue has 12 templates.
`;

function block(overrides = {}) {
  const record = {
    statement: "The web app runs on Next.js 15 and Postgres.",
    id: "F-0001",
    date: "2026-12-01",
    category: "product",
    confidence: "confirmed",
    status: "active",
    source: "brain/facts/project.md",
    quote: "Web app: Next.js 15, Postgres, deployed on Vercel.",
    ...overrides,
  };
  return renderFactRecord(record);
}

async function brainDir(project) {
  const dir = await mkdtemp(join(tmpdir(), "fact-deps-"));
  await mkdir(join(dir, "brain/facts"), { recursive: true });
  await writeFile(join(dir, "brain/facts/project.md"), project, "utf8");
  return dir;
}

async function report(records) {
  const dir = await brainDir(`${SOURCE_MD}\n${records.join("\n")}`);
  return validateFactFormatInDir(dir, { today: TODAY });
}

const errors = (r) => r.issues.filter((i) => i.level === "error");
const warnings = (r) => r.issues.filter((i) => i.level === "warn");

test("depends_on and invalidated_on parse and render round-trip", () => {
  const rendered = block({ dependsOn: ["F-0002", "F-0003"], invalidatedOn: "2026-12-12" });
  assert.match(rendered, /^ {2}depends_on: F-0002, F-0003$/m);
  assert.match(rendered, /^ {2}invalidated_on: 2026-12-12$/m);
  const { records } = parseFactRecordsFromMarkdown("brain/facts/project.md", rendered);
  assert.deepEqual(records[0].dependsOn, ["F-0002", "F-0003"]);
  assert.equal(records[0].invalidatedOn, "2026-12-12");
  assert.equal(renderFactRecord(records[0]), rendered);
});

test("a fact may declare a dependency and still pass", async () => {
  const r = await report([
    block(),
    block({ id: "F-0002", dependsOn: ["F-0001"], statement: "Prices start from the catalogue." }),
  ]);
  assert.deepEqual(errors(r), []);
});

test("a dependency on an id that does not exist is an error", async () => {
  const r = await report([block({ dependsOn: ["F-0099"] })]);
  assert.ok(
    errors(r).some((e) =>
      /depends on `F-0099`, which is not a fact in brain\/facts\//.test(e.message),
    ),
  );
});

test("a fact cannot depend on itself, twice, or on a malformed id", async () => {
  const self = await report([block({ dependsOn: ["F-0001"] })]);
  assert.ok(errors(self).some((e) => /cannot depend on itself/.test(e.message)));

  const repeated = await report([block(), block({ id: "F-0002", dependsOn: ["F-0001", "F-0001"] })]);
  assert.ok(errors(repeated).some((e) => /depends_on repeats `F-0001`/.test(e.message)));

  const malformed = await report([block({ dependsOn: ["fact-2"] })]);
  assert.ok(errors(malformed).some((e) => /depends_on `fact-2` must look like F-0001/.test(e.message)));

  const empty = await report([block().replace(/^ {2}quote:/m, "  depends_on:\n  quote:")]);
  assert.ok(errors(empty).some((e) => /`depends_on` is empty/.test(e.message)));
});

test("a dependency cycle is an error", async () => {
  const r = await report([
    block({ id: "F-0001", dependsOn: ["F-0002"] }),
    block({ id: "F-0002", dependsOn: ["F-0001"] }),
  ]);
  assert.ok(errors(r).some((e) => /form a dependency cycle/.test(e.message)));
});

test("revoking a fact fails the facts that rest on it, naming the fix", async () => {
  const r = await report([
    block({ status: "retired", retiredOn: "2026-12-10" }),
    block({ id: "F-0002", dependsOn: ["F-0001"], statement: "Prices start from the catalogue." }),
  ]);
  const error = errors(r).find((e) => /depends on `F-0001`/.test(e.message));
  assert.ok(error);
  assert.match(error.message, /was revoked on 2026-12-10/);
  assert.match(error.message, /set `invalidated_on: YYYY-MM-DD` on `F-0002` or retire it/);
});

test("marking the dependent invalidated clears the error and blocks it downstream", async () => {
  const r = await report([
    block({ status: "retired", retiredOn: "2026-12-10" }),
    block({
      id: "F-0002",
      dependsOn: ["F-0001"],
      invalidatedOn: "2026-12-12",
      statement: "Prices start from the catalogue.",
    }),
  ]);
  assert.deepEqual(errors(r), []);
  assert.deepEqual(r.blockedIds, ["F-0001", "F-0002"]);
  assert.ok(warnings(r).some((w) => /Blocked: F-0001, F-0002/.test(w.message)));

  const state = computeFactDependencyState(r.records);
  assert.deepEqual([...state.revoked], ["F-0001"]);
  assert.deepEqual([...state.invalidated], ["F-0002"]);
});

test("invalidation carries through a chain of facts", async () => {
  const chain = (thirdInvalidated) => [
    block({ status: "retired", retiredOn: "2026-12-10" }),
    block({
      id: "F-0002",
      dependsOn: ["F-0001"],
      invalidatedOn: "2026-12-12",
      statement: "Prices start from the catalogue.",
    }),
    block({
      id: "F-0003",
      dependsOn: ["F-0002"],
      statement: "The catalogue holds 12 templates.",
      ...(thirdInvalidated ? { invalidatedOn: "2026-12-13" } : {}),
    }),
  ];

  const broken = await report(chain(false));
  const error = errors(broken).find((e) => /`F-0003` depends on `F-0002`/.test(e.message));
  assert.ok(error);
  assert.match(error.message, /is invalidated on 2026-12-12/);
  assert.deepEqual(broken.blockedIds, ["F-0001", "F-0002", "F-0003"]);

  const fixed = await report(chain(true));
  assert.deepEqual(errors(fixed), []);
});

test("a retired dependent needs no invalidation", async () => {
  const r = await report([
    block({ status: "retired", retiredOn: "2026-12-10" }),
    block({
      id: "F-0002",
      dependsOn: ["F-0001"],
      status: "retired",
      retiredOn: "2026-12-11",
      statement: "Prices start from the catalogue.",
    }),
  ]);
  assert.deepEqual(errors(r), []);
});

test("invalidated_on needs a dependency, a real date and no retirement", async () => {
  const alone = await report([block({ invalidatedOn: "2026-12-12" })]);
  assert.ok(errors(alone).some((e) => /`invalidated_on` needs `depends_on`/.test(e.message)));

  const bad = await report([
    block(),
    block({ id: "F-0002", dependsOn: ["F-0001"], invalidatedOn: "2026-13-01" }),
  ]);
  assert.ok(errors(bad).some((e) => /invalidated_on `2026-13-01` must be a real calendar date/.test(e.message)));

  const retired = await report([
    block(),
    block({
      id: "F-0002",
      dependsOn: ["F-0001"],
      status: "retired",
      retiredOn: "2026-12-11",
      invalidatedOn: "2026-12-12",
    }),
  ]);
  assert.ok(errors(retired).some((e) => /`invalidated_on` is not allowed when status is `retired`/.test(e.message)));
});

test("invalidated_on cannot predate the fact or the revocation it follows", async () => {
  const beforeDate = await report([
    block(),
    block({ id: "F-0002", dependsOn: ["F-0001"], invalidatedOn: "2026-11-30", date: "2026-12-01" }),
  ]);
  assert.ok(errors(beforeDate).some((e) => /invalidated_on is before date/.test(e.message)));

  const beforeRevocation = await report([
    block({ status: "retired", retiredOn: "2026-12-10" }),
    block({
      id: "F-0002",
      dependsOn: ["F-0001"],
      invalidatedOn: "2026-12-05",
      statement: "Prices start from the catalogue.",
    }),
  ]);
  assert.ok(
    errors(beforeRevocation).some((e) =>
      /invalidated_on `2026-12-05` is before `F-0001` stopped being usable \(`2026-12-10`\)/.test(e.message),
    ),
  );
});

test("invalidated_on without a revoked dependency is an error", async () => {
  const r = await report([
    block(),
    block({ id: "F-0002", dependsOn: ["F-0001"], invalidatedOn: "2026-12-12" }),
  ]);
  assert.ok(
    errors(r).some((e) => /is invalidated, but nothing it depends on is revoked or invalidated/.test(e.message)),
  );
});

test("resting on a superseded or unconfirmed fact warns", async () => {
  const r = await report([
    block({ status: "superseded" }),
    block({ id: "F-0002", supersedes: "F-0001", statement: "The web app runs on Next.js 15." }),
    block({ id: "F-0003", dependsOn: ["F-0001"], statement: "Prices start from the catalogue." }),
    block({
      id: "F-0004",
      confidence: "confirm",
      statement: "[CONFIRM] The setup costs 900 euros.",
    }),
    block({ id: "F-0005", dependsOn: ["F-0004"], statement: "The first call is a paid setup." }),
  ]);
  assert.ok(warnings(r).some((w) => /depends on `F-0001`, which is superseded/.test(w.message)));
  assert.ok(warnings(r).some((w) => /rests on `F-0004`, which is still \[CONFIRM\]/.test(w.message)));
});

test("claims drop retired and invalidated facts from answers but keep them listed", () => {
  const md = `# Facts

## Ground truth

* Prices start at 900 euros.

  id: F-0001
  date: 2026-12-01
  category: pricing
  confidence: confirmed
  status: active
  source: brain/facts/project.md
  quote: "Prices start at 900 euros."

* Setup is quoted after a start call.

  id: F-0002
  date: 2026-12-01
  category: offer
  confidence: confirmed
  status: retired
  source: brain/facts/project.md
  retired_on: 2026-12-10
  quote: "Setup is quoted after a start call."

* The catalogue has 12 templates.

  id: F-0003
  date: 2026-12-01
  category: product
  confidence: confirmed
  status: active
  source: brain/facts/project.md
  depends_on: F-0002
  invalidated_on: 2026-12-12
  quote: "The catalogue has 12 templates."
`;
  const claims = parseClaimsFromMarkdown("brain/facts/project.md", md);
  assert.equal(claims.length, 3);
  assert.equal(claims[0].invalidated, undefined);
  assert.equal(claims[1].invalidated, true);
  assert.equal(claims[1].id, "F-0002");
  assert.equal(claims[2].invalidated, true);

  const hits = searchClaims(claims, "catalogue templates");
  assert.equal(hits.length, 0);
  const kept = searchClaims(claims, "prices euros");
  assert.equal(kept.length, 1);
  assert.equal(kept[0].id, "F-0001");
});
