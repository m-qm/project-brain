import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildSpecKitConstitutionPrompt,
  buildSpecKitPromptFromDir,
  writeSpecKitPromptFile,
} from "../dist/speckit.js";

const example = fileURLToPath(new URL("../../../examples/fictional-saas-brain/", import.meta.url));

const input = {
  projectName: "Acme",
  projectMission: "Ship invoices fast.",
  projectDescription: "Ship invoices fast.",
  factBullets: ["Stack: Node"],
  storyTitle: "",
  storyProblem: "",
  storyBuilt: "",
  storyProof: "",
  openQuestions: ["[CONFIRM] Pricing", "Auth provider"],
};

test("prompt starts with the cursor skill command and links to brain/", () => {
  const text = buildSpecKitConstitutionPrompt(input);
  assert.ok(text.startsWith("/speckit-constitution Create the constitution for Acme."));
  assert.match(text, /Mission: Ship invoices fast\./);
  assert.match(text, /brain\/facts\//);
  assert.match(text, /\[CONFIRM\]/);
});

test("prompt lists open questions once, without a doubled [CONFIRM]", () => {
  const text = buildSpecKitConstitutionPrompt(input);
  assert.match(text, /\* Pricing/);
  assert.match(text, /\* Auth provider/);
  assert.doesNotMatch(text, /\[CONFIRM\] \[CONFIRM\]/);
});

test("prompt does not copy fact bullets (single source of truth)", () => {
  assert.doesNotMatch(buildSpecKitConstitutionPrompt(input), /Stack: Node/);
});

test("builds from the example brain on disk", async () => {
  const text = await buildSpecKitPromptFromDir(example);
  assert.match(text, /Taskflow Lite/);
});

test("write mode creates the file; empty dir fails clearly", async () => {
  const out = await mkdtemp(join(tmpdir(), "speckit-"));
  await assert.rejects(() => writeSpecKitPromptFile(out), /No brain found/);
});

test("open-questions intro line from the template is not listed as a question", async () => {
  const out = await mkdtemp(join(tmpdir(), "speckit-"));
  const { mkdir, writeFile } = await import("node:fs/promises");
  await mkdir(join(out, "brain/facts"), { recursive: true });
  await writeFile(join(out, "brain/facts/project.md"), "# Project facts — Acme\n\n## Mission\n\nM.\n\n## Ground truth\n\n* a\n");
  await writeFile(
    join(out, "brain/open-questions.md"),
    "# Open questions\n\nThe agent must **not** guess answers here. Ask the human or mark `[CONFIRM]` in drafts.\n\n* [CONFIRM] Pricing\n",
  );
  const text = await buildSpecKitPromptFromDir(out);
  assert.match(text, /\* Pricing/);
  assert.doesNotMatch(text, /must \*\*not\*\* guess/);
});
