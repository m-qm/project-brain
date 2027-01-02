import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { askFromDir, DEFAULT_MAX_STEPS } from "../dist/index.js";

const example = resolve(fileURLToPath(new URL("../../../examples/fictional-saas-brain/", import.meta.url)));

/** A brain with no stories, so a question the facts do not cover can never resolve itself. */
const scratch = mkdtempSync(join(tmpdir(), "brain-step-limit-"));
cpSync(example, scratch, { recursive: true });
rmSync(join(scratch, "brain", "stories"), { recursive: true, force: true });

after(() => rmSync(scratch, { recursive: true, force: true }));

test("a task that would loop forever stops at the step limit and keeps what it has", async () => {
  const result = await askFromDir(scratch, "Who runs the onboarding ritual?", {
    maxSteps: 5,
    maxRetrieve: 1000,
    maxRevise: 1000,
  });

  assert.equal(result.stoppedByLimit, true);
  assert.equal(result.steps, 5);
  assert.equal(result.maxSteps, 5);
  assert.equal(result.loops.length, 5);
  assert.equal(result.decision, "ask_human");
  const gap = result.gaps.find((item) => item.code === "step_limit");
  assert.ok(gap, "the cut is reported as a step_limit gap");
  assert.match(gap.detail, /5 of 5 steps/);
  assert.match(gap.detail, /not finished/);
  assert.equal(result.draft.status, "held");
  assert.ok(result.reads.length > 0, "the reads gathered before the cut come back with it");
  assert.ok(result.issues.some((issue) => issue.code === "step_limit"));
});

test("the same task without a raised budget ends on its own, not on the cap", async () => {
  const result = await askFromDir(scratch, "Who runs the onboarding ritual?");
  assert.equal(result.stoppedByLimit, false);
  assert.equal(result.maxSteps, DEFAULT_MAX_STEPS);
  assert.ok(result.steps < DEFAULT_MAX_STEPS);
  assert.equal(result.decision, "ask_human");
  assert.equal(result.gaps.some((gap) => gap.code === "step_limit"), false);
});

test("a task that needs a second step is cut after the first when the cap is one", async () => {
  const result = await askFromDir(example, "Why did Monday standup happen?", { maxSteps: 1 });
  assert.equal(result.stoppedByLimit, true);
  assert.equal(result.steps, 1);
  assert.deepEqual(result.loops, ["retrieve_again"]);
});

test("an answered question is not reported as cut", async () => {
  const result = await askFromDir(example, "Is billing implemented in v1?");
  assert.equal(result.decision, "pass");
  assert.equal(result.stoppedByLimit, false);
  assert.equal(result.steps, 1);
  assert.equal(result.maxSteps, DEFAULT_MAX_STEPS);
  assert.equal(result.draft.status, "ready");
});

test("a cap that is not a positive whole number is refused with a plain message", async () => {
  await assert.rejects(
    () => askFromDir(example, "Is billing implemented in v1?", { maxSteps: 0 }),
    /maxSteps must be a positive whole number, got 0/,
  );
  await assert.rejects(
    () => askFromDir(example, "Is billing implemented in v1?", { maxSteps: 2.5 }),
    /maxSteps must be a positive whole number/,
  );
});
