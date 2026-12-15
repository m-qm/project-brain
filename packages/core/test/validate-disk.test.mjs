import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateBrainDir } from "../dist/validate-disk.js";
import { writeBrainToDisk } from "../dist/disk.js";
import { STUDIO_OPEN_QUESTIONS } from "../dist/pack.js";

const example = fileURLToPath(new URL("../../../examples/fictional-saas-brain/", import.meta.url));

const emptyStudio = {
  projectName: "Casa Norte",
  projectDescription: "(edit me) One sentence: what the studio sells, and to whom.",
  factBullets: ["(edit me) Legal name, location, team size, languages"],
  storyTitle: "How we work",
  storyProblem: "(edit me) Which client problem do we solve?",
  storyBuilt: "(edit me) How an engagement runs.",
  storyProof: "(edit me) What a client can check.",
  openQuestions: STUDIO_OPEN_QUESTIONS,
  template: "studio",
};

async function scaffold(input) {
  const dir = await mkdtemp(join(tmpdir(), "brain-"));
  await writeBrainToDisk(dir, input);
  return dir;
}

async function fillStudio(dir, { keepQuestions }) {
  const facts = {
    "brain/facts/offers.md": "* Website redesign: 5 pages, copy and launch, from 2400 EUR, 4 weeks",
    "brain/facts/clients.md": "* Ideal client: independent hotels and restaurants in Catalonia\n* Named in public: none yet",
    "brain/facts/voice.md": "* We write in Spanish and Catalan, informal tu\n* Warm and direct; we say \"encargo\", never \"solucion integral\"",
    "brain/facts/never-say.md": "* No traffic or sales numbers\n* No fixed deadlines under 3 weeks",
  };
  for (const [rel, bullets] of Object.entries(facts)) {
    const text = await readFile(join(dir, rel), "utf8");
    await writeFile(join(dir, rel), text.replace(/^\* .*$/gm, "").replace("## Ground truth\n", `## Ground truth\n\n${bullets}`));
  }
  await writeFile(
    join(dir, "brain/facts/project.md"),
    "# Project facts \u2014 Casa Norte\n\n## Mission\n\nWe design and build websites for small hotels and restaurants.\n\n## Ground truth\n\n* Studio of two people in Girona\n\n## Do not invent\n\nAnything not listed above must be confirmed.\n",
  );
  await writeFile(
    join(dir, "brain/stories/how-we-work.md"),
    "# How we work\n\n## Problem\n\nSmall hotels lose bookings to slow sites.\n\n## How the offer works\n\nFixed scope, weekly demo.\n\n## How we know it works\n\nPast sites are live and linked from our portfolio.\n",
  );
  await writeFile(
    join(dir, "brain/open-questions.md"),
    keepQuestions
      ? "# Open questions\n\n* [CONFIRM] Can we quote the 2400 EUR price in public?\n* [CONFIRM] Which client names can be public?\n"
      : "# Open questions\n\n* (none yet)\n",
  );
}

test("empty studio scaffold fails: placeholders left", async () => {
  const dir = await scaffold(emptyStudio);
  const r = await validateBrainDir(dir);
  assert.equal(r.status, "failed");
  assert.equal(r.ok, false);
  const errors = r.issues.filter((i) => i.level === "error").map((i) => i.message);
  assert.ok(errors.some((m) => /Placeholder left in brain\/facts\/offers\.md/.test(m)));
  assert.ok(errors.some((m) => /Placeholder left in brain\/facts\/project\.md/.test(m)));
  assert.ok(errors.some((m) => /Placeholder left in brain\/stories\//.test(m)));
});

test("sample data from a URL scan (Example Domain) fails, with a duplicated mission", async () => {
  const dir = await scaffold({
    projectName: "Example Domain",
    projectDescription: "Example Domain: Example Domain.",
    factBullets: [
      "Customer inputs: This domain is for use in documentation examples without needing permission.",
      "Source: https://example.com",
    ],
    storyTitle: "How we work",
    storyProblem: "Visitors need a page.",
    storyBuilt: "A static page.",
    storyProof: "It loads.",
    openQuestions: ["Which prices need confirmation?"],
  });
  const r = await validateBrainDir(dir);
  assert.equal(r.status, "failed");
  const errors = r.issues.filter((i) => i.level === "error").map((i) => i.message);
  assert.ok(errors.some((m) => /Sample data/.test(m)));
  assert.ok(errors.some((m) => /Mission/.test(m)));
});

test("duplicated mission and empty mission are rejected", async () => {
  const base = {
    projectName: "Casa Norte",
    projectDescription: "We build websites for hotels. We build websites for hotels.",
    factBullets: ["Studio of two people in Girona"],
    storyTitle: "How we work",
    storyProblem: "Slow sites.",
    storyBuilt: "Fixed scope.",
    storyProof: "Live sites.",
    openQuestions: [],
  };
  let r = await validateBrainDir(await scaffold(base));
  assert.equal(r.status, "failed");
  assert.ok(r.issues.some((i) => /repeats the same phrase/.test(i.message)));

  const dir = await scaffold({ ...base, projectDescription: "We build websites for hotels." });
  await writeFile(
    join(dir, "brain/facts/project.md"),
    "# Project facts \u2014 Casa Norte\n\n## Mission\n\n\n## Ground truth\n\n* Studio of two people\n",
  );
  r = await validateBrainDir(dir);
  assert.equal(r.status, "failed");
  assert.ok(r.issues.some((i) => /Mission is empty/.test(i.message)));
});

test("half-filled brain with open questions is a draft, not a pass", async () => {
  const dir = await scaffold(emptyStudio);
  await fillStudio(dir, { keepQuestions: true });
  const r = await validateBrainDir(dir);
  assert.equal(r.status, "draft");
  assert.equal(r.ok, false);
  assert.equal(r.openQuestions, 2);
  assert.ok(r.issues.some((i) => /Draft: 2 open questions/.test(i.message)));
});

test("a [CONFIRM] inside a fact counts as open", async () => {
  const dir = await scaffold(emptyStudio);
  await fillStudio(dir, { keepQuestions: false });
  await writeFile(join(dir, "brain/facts/offers.md"), "# Offers\n\n## Ground truth\n\n* Website redesign, price [CONFIRM]\n");
  const r = await validateBrainDir(dir);
  assert.equal(r.status, "draft");
  assert.equal(r.openQuestions, 1);
});

test("complete brain with nothing open is ready", async () => {
  const dir = await scaffold(emptyStudio);
  await fillStudio(dir, { keepQuestions: false });
  const r = await validateBrainDir(dir);
  assert.deepEqual(r.issues.filter((i) => i.level === "error"), []);
  assert.equal(r.status, "ready");
  assert.equal(r.ok, true);
  assert.equal(r.openQuestions, 0);
});

test("the fictional example is a valid draft (two open questions)", async () => {
  const r = await validateBrainDir(example);
  assert.equal(r.status, "draft");
  assert.equal(r.openQuestions, 2);
});

test("missing required files still fail", async () => {
  const dir = await mkdtemp(join(tmpdir(), "brain-"));
  const r = await validateBrainDir(dir);
  assert.equal(r.status, "failed");
});
