import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  parseFactRecordsFromMarkdown,
  renderFactRecord,
  validateFactFormatInDir,
} from "../dist/fact-format.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const TODAY = "2026-12-15";

const SOURCE_MD = `# Project facts — Test

## Ground truth

* Web app: Next.js 15, Postgres, deployed on Vercel.
* Users: internal dogfood only; no public launch yet.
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

async function brainDir(files) {
  const dir = await mkdtemp(join(tmpdir(), "fact-format-"));
  await mkdir(join(dir, "brain/facts"), { recursive: true });
  await writeFile(join(dir, "brain/facts/project.md"), files.project ?? SOURCE_MD, "utf8");
  for (const [rel, text] of Object.entries(files.extra ?? {})) {
    await mkdir(join(dir, rel, ".."), { recursive: true });
    await writeFile(join(dir, rel), text, "utf8");
  }
  return dir;
}

async function errorsFor(records, files = {}) {
  const dir = await brainDir({
    ...files,
    project: `${SOURCE_MD}\n${records.join("\n")}`,
  });
  const report = await validateFactFormatInDir(dir, { today: TODAY });
  return { report, errors: report.issues.filter((i) => i.level === "error") };
}

test("parses a fact block into fields, section and line", () => {
  const { records, legacyBullets } = parseFactRecordsFromMarkdown(
    "brain/facts/project.md",
    `${SOURCE_MD}\n${block()}`,
  );
  assert.equal(legacyBullets, 2);
  assert.equal(records.length, 1);
  const [fact] = records;
  assert.equal(fact.id, "F-0001");
  assert.equal(fact.category, "product");
  assert.equal(fact.confidence, "confirmed");
  assert.equal(fact.status, "active");
  assert.equal(fact.quote, "Web app: Next.js 15, Postgres, deployed on Vercel.");
  assert.equal(fact.section, "Ground truth");
  assert.equal(fact.line, 8);
});

test("render then parse round-trips a record", () => {
  const rendered = block({ supersedes: "F-0002" });
  const { records } = parseFactRecordsFromMarkdown("brain/facts/project.md", rendered);
  assert.equal(records.length, 1);
  assert.equal(records[0].supersedes, "F-0002");
  assert.equal(renderFactRecord(records[0]), rendered);
});

test("a valid record passes", async () => {
  const { report, errors } = await errorsFor([block()]);
  assert.deepEqual(errors, []);
  assert.equal(report.ok, true);
  assert.equal(report.records.length, 1);
});

test("missing and unknown fields are errors", async () => {
  const missing = block().replace(/^  category: .*\n/m, "");
  const typo = `${block()}  cateogry: product\n`;
  const { errors } = await errorsFor([missing, typo.replace("F-0001", "F-0002")]);
  assert.ok(errors.some((e) => /missing required field `category`/.test(e.message)));
  assert.ok(errors.some((e) => /unknown field `cateogry`/.test(e.message)));
});

test("bad id format and duplicate ids are errors", async () => {
  const { errors } = await errorsFor([block({ id: "fact-1" }), block(), block()]);
  assert.ok(errors.some((e) => /must look like F-0001/.test(e.message)));
  assert.ok(errors.some((e) => /is already used at/.test(e.message)));
});

test("dates must be real and not in the future", async () => {
  const { errors } = await errorsFor([
    block({ date: "2026-02-30" }),
    block({ id: "F-0002", date: "2027-01-01" }),
  ]);
  assert.ok(errors.some((e) => /real calendar date/.test(e.message)));
  assert.ok(errors.some((e) => /is in the future/.test(e.message)));
});

test("category must come from the fixed list", async () => {
  const { errors } = await errorsFor([block({ category: "misc" })]);
  assert.ok(errors.some((e) => /category `misc` must be one of/.test(e.message)));
});

test("confidence and the [CONFIRM] marker must agree", async () => {
  const { errors } = await errorsFor([
    block({ confidence: "confirm" }),
    block({ id: "F-0002", statement: "[CONFIRM] Billing is not implemented." }),
  ]);
  assert.ok(errors.some((e) => /must carry a \[CONFIRM\] marker/.test(e.message)));
  assert.ok(errors.some((e) => /carries \[CONFIRM\] but confidence is `confirmed`/.test(e.message)));
});

test("a confirm fact with the marker passes", async () => {
  const { errors } = await errorsFor([
    block({ confidence: "confirm", statement: "[CONFIRM] Billing is not implemented in v1." }),
  ]);
  assert.deepEqual(errors, []);
});

test("quote must appear in the source file", async () => {
  const { errors } = await errorsFor([block({ quote: "We have 400 paying customers." })]);
  assert.ok(errors.some((e) => /quote not found in brain\/facts\/project.md/.test(e.message)));
});

test("a missing source file warns instead of failing", async () => {
  const { report, errors } = await errorsFor([block({ source: "brain/facts/missing.md" })]);
  assert.deepEqual(errors, []);
  assert.ok(report.issues.some((i) => i.level === "warn" && /not found; quote could not be checked/.test(i.message)));
});

test("source must be a path inside the repo or a scheme ref", async () => {
  const { errors } = await errorsFor([block({ source: "somewhere" })]);
  assert.ok(errors.some((e) => /must be a path inside the repo/.test(e.message)));
});

test("a source can be a code file, and the quote is checked there", async () => {
  const { errors } = await errorsFor(
    [
      block({
        statement: "The queue stays outside brain/.",
        source: "packages/core/src/queue.ts",
        quote: "The queue stays outside brain/.",
      }),
    ],
    {
      extra: {
        "packages/core/src/queue.ts":
          'if (isInside(brainDir, queue)) throw new Error("The queue stays outside brain/.");\n',
      },
    },
  );
  assert.deepEqual(errors, []);
});

test("a quote that is not in the code file it cites is an error", async () => {
  const { errors } = await errorsFor(
    [block({ source: "packages/core/src/queue.ts", quote: "the queue lives in brain/" })],
    { extra: { "packages/core/src/queue.ts": "// nothing about that here\n" } },
  );
  assert.ok(errors.some((e) => /quote not found in packages\/core\/src\/queue\.ts/.test(e.message)));
});

test("a source can be a file at the root of the repo", async () => {
  const { errors } = await errorsFor(
    [
      block({
        statement: "The CLI runs from the repo root through the pnpm brain script.",
        source: "package.json",
        quote: '"brain": "node ./packages/cli/dist/index.js"',
      }),
    ],
    { extra: {} },
  );
  // package.json is the real one at the repo root, so the quote resolves there.
  assert.deepEqual(errors, []);
});

test("a source path cannot climb out of the repo", async () => {
  const { errors } = await errorsFor([block({ source: "docs/../../etc/passwd.md" })]);
  assert.ok(errors.some((e) => /must stay inside the repo/.test(e.message)));
});

test("a scheme source skips the quote check", async () => {
  const { errors } = await errorsFor([
    block({ source: "telegram:2026-12-15T12:10", quote: "lo dejamos en 19 dólares" }),
  ]);
  assert.deepEqual(errors, []);
});

test("retired facts need retired_on, others must not have it", async () => {
  const { errors } = await errorsFor([
    block({ status: "retired" }),
    block({ id: "F-0002", retiredOn: "2026-12-10" }),
  ]);
  assert.ok(errors.some((e) => /needs `retired_on/.test(e.message)));
  assert.ok(errors.some((e) => /only allowed when status is `retired`/.test(e.message)));
});

test("supersedes must point at a superseded fact", async () => {
  const { errors } = await errorsFor([
    block(),
    block({ id: "F-0002", supersedes: "F-0001" }),
  ]);
  assert.ok(errors.some((e) => /is `active`; set it to `superseded`/.test(e.message)));

  const missing = await errorsFor([block({ supersedes: "F-0999" })]);
  assert.ok(missing.errors.some((e) => /which is not a fact in brain\/facts\//.test(e.message)));

  const self = await errorsFor([block({ supersedes: "F-0001" })]);
  assert.ok(self.errors.some((e) => /cannot supersede itself/.test(e.message)));
});

test("a correction pair passes", async () => {
  const { errors } = await errorsFor([
    block({ status: "superseded" }),
    block({
      id: "F-0002",
      date: "2026-12-10",
      statement: "The web app runs on Next.js 15 and Postgres, deployed on Vercel.",
      supersedes: "F-0001",
    }),
  ]);
  assert.deepEqual(errors, []);
});

test("legacy bullets are silent when no fact uses the format", async () => {
  const dir = await brainDir({});
  const report = await validateFactFormatInDir(dir, { today: TODAY });
  assert.deepEqual(report.issues, []);
  assert.equal(report.legacyBullets, 2);
});

test("repo brain and the example brain pass the fact check", async () => {
  const repo = await validateFactFormatInDir(repoRoot, { today: TODAY });
  assert.equal(repo.issues.filter((i) => i.level === "error").length, 0);
  assert.equal(repo.records.length, 0);
  assert.ok(repo.legacyBullets > 0);

  const example = await validateFactFormatInDir(join(repoRoot, "examples/fictional-saas-brain"), {
    today: TODAY,
  });
  assert.equal(example.issues.filter((i) => i.level === "error").length, 0);
  assert.equal(example.records.length, 5);
});
