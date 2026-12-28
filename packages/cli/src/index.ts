#!/usr/bin/env node
import { Command } from "commander";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { quickstartText, reviewAfterExtractText } from "./quickstart-text.js";
import {
  writeBrainToDisk,
  validateBrainDir,
  STUDIO_OPEN_QUESTIONS,
  evalDraftAgainstDir,
  askFromDir,
  buildBehaviorSet,
  checkBehaviorSet,
  decideQueueItem,
  enqueueDraft,
  getTelegramUpdates,
  listQueue,
  notifyPendingDrafts,
  applyTelegramUpdate,
  buildBriefFromDir,
  buildClaimsIndex,
  searchBrainWithClaims,
  extractBrainFromWebsiteUrl,
  mergeExtractIntoBrain,
  type EvalCheck,
  setupAgentKnowledgeBase,
  printSetupSummary,
  EMPTY_BRAIN_INPUT,
  loadBrainInputFromDir,
  suggestGapFills,
  captureFacts,
  listPendingFacts,
  parseProposals,
  promoteFact,
  FACT_CATEGORIES,
  type BrainInput,
  type ExtractScanMode,
  type FactProposal,
} from "@agentkbase/core";
import { observeCommand, summarizeToolInput, summarizeToolPayload } from "@agentkbase/core/observe";

const program = new Command();

program
  .name("brain")
  .description("Draft a knowledge base from a public site, then check it before an agent uses it")
  .version("0.1.1");

function resolveExtractMode(opts: { multipage?: boolean; deep?: boolean }): ExtractScanMode {
  if (opts.deep) return "deep";
  if (opts.multipage) return "multipage";
  return "single";
}

function traceHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "invalid-url";
  }
}

type TemplateName = "studio" | "software";

function parseTemplate(value?: string): TemplateName {
  const t = (value ?? "studio").trim().toLowerCase();
  if (t !== "studio" && t !== "software") {
    console.error(`Unknown template "${value}". Use studio or software.`);
    process.exit(1);
  }
  return t;
}

function defaultInput(name: string, description?: string, template: TemplateName = "studio"): BrainInput {
  if (template === "software") {
    return {
      projectName: name,
      projectDescription:
        description ?? "Describe what this project does in one or two sentences.",
      factBullets: ["Stack and repo URL (edit me)", "Current milestone or release (edit me)"],
      storyTitle: "Core system",
      storyProblem: "(What pain does this project solve?)",
      storyBuilt: "(Main components and boundaries.)",
      storyProof: "(Tests, metrics, or review gates.)",
      openQuestions: ["Deployment target", "Auth provider"],
      template,
    };
  }
  return {
    projectName: name,
    projectDescription:
      description ?? "(edit me) One sentence: what the studio sells, and to whom.",
    factBullets: ["(edit me) Legal name, location, team size, languages"],
    storyTitle: "How we work",
    storyProblem: "(edit me) Which client problem do we solve?",
    storyBuilt: "(edit me) How an engagement runs, from first call to delivery.",
    storyProof: "(edit me) What a client can check: past work, reviews, numbers we can prove.",
    openQuestions: STUDIO_OPEN_QUESTIONS,
    template,
  };
}

program
  .command("setup")
  .description("One shot: brain/, Cursor rules, and Engram config for agents")
  .argument("[dir]", "Target directory (repo root)", ".")
  .option("-n, --name <name>", "Project name")
  .option("-d, --description <text>", "Mission / one line description")
  .option("--template <name>", "Starter layout: studio (default) or software", "studio")
  .option("--url <url>", "Prefill from public website (calls extract engine)")
  .option("--multipage", "With --url, scan extra same-site pages (heuristic)")
  .option("--deep", "With --url, LLM picks extra pages (falls back to heuristic)")
  .option("--engram-project <slug>", "Engram project slug (default: slug from name)")
  .option("--no-engram", "Skip .engram/config.json and engram.mdc rule")
  .option("--force-engram", "Overwrite Engram config and rule if present")
  .action(
    async (
      dir: string,
      opts: {
        name?: string;
        description?: string;
        url?: string;
        template?: string;
        multipage?: boolean;
        deep?: boolean;
        engramProject?: string;
        engram?: boolean;
        forceEngram?: boolean;
      },
    ) => {
      const target = resolve(dir);
      let input = defaultInput(opts.name ?? "my-project", opts.description, parseTemplate(opts.template));

      if (opts.url?.trim()) {
        const url = opts.url.trim();
        const mode = resolveExtractMode(opts);
        const extract = await observeCommand(
          "brain_extract_url",
          { host: traceHost(url), mode },
          () => extractBrainFromWebsiteUrl(url, { mode }),
          (value) => ({
            ok: true,
            method: value.method,
            scanMode: value.scanMode,
            pageCount: value.pagesFetched.length,
            warningCount: value.warnings.length,
          }),
        );
        input = mergeExtractIntoBrain(input, extract, "replace") as BrainInput;
        for (const w of extract.warnings) console.log(`NOTE: ${w}`);
      }

      const result = await setupAgentKnowledgeBase(target, input, {
        engram: opts.engram,
        forceEngram: opts.forceEngram,
        engramProject: opts.engramProject,
      });
      console.log(printSetupSummary(result));
      if (opts.url?.trim()) console.log(`\n${reviewAfterExtractText()}`);
    },
  );

program
  .command("init")
  .description("Create brain/ layout only (legacy; prefer brain setup)")
  .argument("[dir]", "Target directory", ".")
  .option("-n, --name <name>", "Project name")
  .option("-d, --description <text>", "One line description")
  .action(async (dir: string, opts: { name?: string; description?: string }) => {
    const target = resolve(dir);
    const input = defaultInput(opts.name ?? "my-project", opts.description);
    await writeBrainToDisk(target, input);
    console.log(`Created project brain in ${target}`);
    console.log("");
    console.log("Tip: run `brain setup` instead for Engram + Cursor rules in one step.");
    console.log("");
    console.log("Next:");
    console.log(`  1. Edit ${join(target, "brain/facts/project.md")}`);
    console.log(`  2. Run: brain validate --dir ${target}`);
    console.log(`  3. Run: brain brief --dir ${target}`);
  });

program
  .command("validate")
  .description("Check a brain is ready: no placeholders, no sample data, nothing left to confirm")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--allow-draft", "Exit 0 when the only thing left is open [CONFIRM] questions")
  .action(async (opts: { dir: string; allowDraft?: boolean }) => {
    const target = resolve(opts.dir);
    const result = await observeCommand(
      "brain_validate",
      {},
      () => validateBrainDir(target),
      (value) => ({
        ok: value.ok,
        issueCount: value.issues.length,
        levels: value.issues.slice(0, 8).map((issue) => issue.level),
      }),
    );
    for (const issue of result.issues) {
      const prefix = issue.level === "error" ? "ERROR" : "WARN";
      console.log(`${prefix}: ${issue.message}`);
    }
    if (result.status === "failed" || (!result.status && !result.ok)) {
      process.exitCode = 1;
      console.log(`\nFailed: ${target}`);
      console.log("Fix the errors above. Tip: run from the repo root or pass --dir ./my-app");
    } else if (result.status === "draft") {
      const n = result.openQuestions ?? 0;
      console.log(`\nDraft: ${n} open question${n === 1 ? "" : "s"} (${target}).`);
      console.log("Not ready for agents yet. Answer or remove each [CONFIRM], then run validate again.");
      if (!opts.allowDraft) process.exitCode = 2;
    } else {
      console.log(`Ready (${target}). No placeholders, no sample data, nothing open.`);
    }
  });

program
  .command("capture")
  .description(
    "Record what an agent learned: facts it can check against the repo enter brain/facts/, the rest wait in brain/_inbox/ for a person",
  )
  .option("--dir <path>", "Brain root directory", ".")
  .option("--from <path>", "JSON file holding one proposal or an array of them")
  .option("--statement <text>", "One sentence an agent may repeat")
  .option("--source <path>", "Repo file the statement comes from, or a scheme ref like telegram:2026-12-28T09:47")
  .option("--quote <text>", "Verbatim words from the source")
  .option("--category <name>", `One of: ${FACT_CATEGORIES.join(", ")}`)
  .option("--owner <name>", "Who confirms it (required when the quote cannot be checked)")
  .option("--file <path>", "Where a verified fact is written (default brain/facts/project.md)")
  .option("--date <date>", "Date recorded, YYYY-MM-DD (default today)")
  .option("--json", "Print the full report as JSON")
  .action(
    async (
      opts: {
        dir: string;
        from?: string;
        statement?: string;
        source?: string;
        quote?: string;
        category?: string;
        owner?: string;
        file?: string;
        date?: string;
        json?: boolean;
      },
    ) => {
      const target = resolve(opts.dir);
      let proposals: FactProposal[] = [];
      try {
        if (opts.from) {
          proposals = parseProposals(JSON.parse(await readFile(resolve(opts.from), "utf8")));
        } else if (opts.statement) {
          proposals = [
            {
              statement: opts.statement,
              source: opts.source ?? "",
              quote: opts.quote ?? "",
              category: (opts.category ?? "") as FactProposal["category"],
              owner: opts.owner,
              file: opts.file,
              date: opts.date,
            },
          ];
        } else {
          console.error("Pass --from <file.json> or --statement/--source/--quote/--category.");
          process.exitCode = 1;
          return;
        }
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
        return;
      }

      const report = await observeCommand(
        "brain_capture",
        { count: proposals.length },
        () => captureFacts(target, proposals),
        (value) => ({
          ok: value.ok,
          written: value.written.length,
          pending: value.pending.length,
          invalid: value.outcomes.filter((outcome) => outcome.kind === "invalid").length,
        }),
      );

      if (opts.json) {
        console.log(JSON.stringify({ dir: target, ...report }, null, 2));
      } else {
        for (const outcome of report.outcomes) {
          const where = outcome.id ? `${outcome.id} ` : "";
          if (outcome.kind === "written") console.log(`WROTE  ${where}${outcome.path}  ${outcome.statement}`);
          else if (outcome.kind === "pending") console.log(`INBOX  ${where}${outcome.path}  ${outcome.statement}`);
          else if (outcome.kind === "duplicate") console.log(`SKIP   ${outcome.statement}  (${outcome.reason})`);
          else console.log(`ERROR  ${outcome.statement}  (${outcome.reason})`);
        }
        const written = report.written.length;
        const pending = report.pending.length;
        console.log(
          `\n${written} written to brain/facts/, ${pending} waiting in brain/_inbox/. Run \`brain validate --dir ${opts.dir}\`.`,
        );
      }
      if (!report.ok) process.exitCode = 1;
    },
  );

program
  .command("inbox")
  .description("List facts waiting for a person in brain/_inbox/")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--json", "Print JSON")
  .action(async (opts: { dir: string; json?: boolean }) => {
    const target = resolve(opts.dir);
    const pending = await listPendingFacts(target);
    if (opts.json) {
      console.log(JSON.stringify({ dir: target, count: pending.length, pending }, null, 2));
      return;
    }
    if (pending.length === 0) {
      console.log("Nothing waiting for approval.");
      return;
    }
    console.log(`${pending.length} fact(s) waiting for approval (${target})\n`);
    for (const record of pending) {
      console.log(`${record.id}  ${record.category}  owner: ${record.owner ?? "(missing)"}`);
      console.log(`  ${record.statement}`);
      console.log(`  source: ${record.source}`);
      console.log(`  quote: "${record.quote}"`);
      console.log("");
    }
    console.log("Approve one: brain promote <id> --by <your name>");
  });

program
  .command("promote")
  .description("Approve a pending fact: it leaves brain/_inbox/ and enters brain/facts/")
  .argument("<id>", "Fact id from brain/_inbox/ (F-0001)")
  .requiredOption("--by <name>", "The person approving it, recorded as owner")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--file <path>", "Where it is written (default brain/facts/project.md)")
  .option("--json", "Print JSON")
  .action(async (id: string, opts: { by: string; dir: string; file?: string; json?: boolean }) => {
    const target = resolve(opts.dir);
    try {
      const result = await observeCommand(
        "brain_promote",
        { id },
        () => promoteFact(target, { id, by: opts.by, file: opts.file }),
        (value) => ({ ok: true, id: value.record.id, path: value.path }),
      );
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      console.log(`Promoted ${result.record.id} to ${result.path}`);
      console.log(`  ${result.record.statement}`);
      console.log(`  owner: ${result.record.owner}`);
      console.log("\nRun `brain validate` before committing.");
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  });

program
  .command("eval")
  .description("Check a draft against brain/facts (prices first). Does not write or publish.")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--file <path>", "Draft file to check")
  .option("--text <text>", "Draft text to check")
  .option("--article <path>", "Published article; treat --file/--text as a LinkedIn caption")
  .option("--all", "Run all five review checks, not only invented prices")
  .action(
    async (opts: { dir: string; file?: string; text?: string; article?: string; all?: boolean }) => {
      const draft = opts.text ?? (opts.file ? await readFile(resolve(opts.file), "utf8") : "");
      if (!draft.trim()) {
        console.error("Pass --file or --text with a draft.");
        process.exitCode = 1;
        return;
      }
      const article = opts.article ? await readFile(resolve(opts.article), "utf8") : undefined;
      const checks: EvalCheck = opts.all ? "all" : "offer";
      const result = await observeCommand(
        "brain_eval",
        summarizeToolInput({ draft, checks, article }),
        () => evalDraftAgainstDir(resolve(opts.dir), { draft, checks, article }),
        (value) => ({
          ok: value.ok,
          issueCount: value.issues.length,
          issueCodes: value.issues.map((issue) => issue.code),
        }),
      );
      console.log(JSON.stringify({ dir: result.dir, ok: result.ok, issues: result.issues }, null, 2));
      if (!result.ok) process.exitCode = 1;
    },
  );

program
  .command("ask")
  .description("Plan a question against brain/. Prints evidence and gaps. Does not write or call a model.")
  .argument("[question]", "Question a client would ask")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--text <text>", "Question text, instead of the argument")
  .action(async (question: string | undefined, opts: { dir: string; text?: string }) => {
    const text = (opts.text ?? question ?? "").trim();
    if (!text) {
      console.error("Pass a question or --text.");
      process.exitCode = 1;
      return;
    }
    const result = await observeCommand(
      "brain_ask",
      { query: text },
      () => askFromDir(resolve(opts.dir), text),
      (value) => ({
        ok: value.decision === "pass",
        route: value.plan.route,
        decision: value.decision,
        loops: value.loops,
        draft: value.draft.status,
        gapCodes: value.gaps.map((gap) => gap.code),
        paths: value.reads,
      }),
    );
    console.log(JSON.stringify(result, null, 2));
    if (result.decision !== "pass") process.exitCode = 1;
  });

program
  .command("dataset")
  .description("Print the worker behavior set as JSONL. Eval studios never appear in train.")
  .action(async () => {
    const rows = await observeCommand(
      "brain_dataset",
      {},
      async () => {
        const built = buildBehaviorSet();
        const problems = checkBehaviorSet(built);
        if (problems.length > 0) throw new Error(problems.join("\n"));
        return built;
      },
      (value) => ({
        ok: true,
        rows: value.length,
        train: value.filter((row) => row.split === "train").length,
        eval: value.filter((row) => row.split === "eval").length,
      }),
    );
    for (const row of rows) console.log(JSON.stringify(row));
  });

function queuePaths(dir: string, queue?: string): { brainRoot: string; queueDir: string } {
  const brainRoot = resolve(dir);
  return {
    brainRoot,
    queueDir: queue ? resolve(queue) : join(brainRoot, ".agentkbase", "queue"),
  };
}

const queue = program.command("queue").description("Local approval queue. Writes outside brain/ and does not publish.");

queue
  .command("add")
  .description("Ask brain/ and queue one ready draft. A held question is not stored.")
  .argument("[question]", "Question a client would ask")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--text <text>", "Question text, instead of the argument")
  .option("--queue <path>", "Queue directory, outside brain/")
  .action(async (question: string | undefined, opts: { dir: string; text?: string; queue?: string }) => {
    const text = (opts.text ?? question ?? "").trim();
    if (!text) {
      console.error("Pass a question or --text.");
      process.exitCode = 1;
      return;
    }
    const paths = queuePaths(opts.dir, opts.queue);
    const result = await observeCommand(
      "brain_queue_add",
      { query: text },
      async () => {
        const asked = await askFromDir(paths.brainRoot, text);
        return enqueueDraft({
          brainRoot: paths.brainRoot,
          queueDir: paths.queueDir,
          question: text,
          draft: asked.draft,
        });
      },
      (value) => ({
        ok: value.enqueued,
        enqueued: value.enqueued,
        status: value.enqueued ? value.item.status : "held",
        kind: value.enqueued ? value.item.kind : undefined,
      }),
    );
    console.log(JSON.stringify(result, null, 2));
    if (!result.enqueued) process.exitCode = 1;
  });

queue
  .command("list")
  .description("List queued drafts")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--queue <path>", "Queue directory, outside brain/")
  .action(async (opts: { dir: string; queue?: string }) => {
    const paths = queuePaths(opts.dir, opts.queue);
    const items = await observeCommand(
      "brain_queue_list",
      {},
      () => listQueue(paths.brainRoot, paths.queueDir),
      (value) => ({
        ok: true,
        count: value.length,
        pending: value.filter((item) => item.status === "pending").length,
      }),
    );
    console.log(JSON.stringify(items, null, 2));
  });

function decideCommand(decision: "approve" | "reject"): void {
  queue
    .command(decision)
    .description(
      decision === "approve"
        ? "Approve one pending draft"
        : "Reject one pending draft. The text is kept in brain/facts/refused.md and is not sent again.",
    )
    .argument("<id>", "Queue item id")
    .option("--dir <path>", "Brain root directory", ".")
    .option("--queue <path>", "Queue directory, outside brain/")
    .action(async (id: string, opts: { dir: string; queue?: string }) => {
      const paths = queuePaths(opts.dir, opts.queue);
      try {
        const item = await observeCommand(
          "brain_queue_decide",
          { query: id },
          () =>
            decideQueueItem({
              brainRoot: paths.brainRoot,
              queueDir: paths.queueDir,
              id,
              decision,
            }),
          (value) => ({ ok: true, status: value.status, kind: value.kind }),
        );
        console.log(JSON.stringify(item, null, 2));
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
    });
}

decideCommand("approve");
decideCommand("reject");

function readTelegramConfig(): { token: string; chatId: string } | undefined {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim() ?? "";
  if (!token || !chatId) return undefined;
  return { token, chatId };
}

const telegram = program
  .command("telegram")
  .description("Send a pending draft to Telegram and store Publicar or No. Does not publish.");

telegram
  .command("notify")
  .description("Send each pending draft that has not been sent yet")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--queue <path>", "Queue directory, outside brain/")
  .action(async (opts: { dir: string; queue?: string }) => {
    const config = readTelegramConfig();
    if (!config) {
      console.error("Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.");
      process.exitCode = 1;
      return;
    }
    const paths = queuePaths(opts.dir, opts.queue);
    try {
      const sent = await notifyPendingDrafts({ ...paths, config });
      console.log(JSON.stringify({ sent: sent.map((item) => item.id) }, null, 2));
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  });

telegram
  .command("poll")
  .description("Wait for Publicar or No. Ctrl+C stops the wait.")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--queue <path>", "Queue directory, outside brain/")
  .action(async (opts: { dir: string; queue?: string }) => {
    const config = readTelegramConfig();
    if (!config) {
      console.error("Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.");
      process.exitCode = 1;
      return;
    }
    const paths = queuePaths(opts.dir, opts.queue);
    let offset = 0;
    let stop = false;
    process.once("SIGINT", () => {
      stop = true;
    });
    console.log("Esperando Publicar o No. Ctrl+C para salir.");
    while (!stop) {
      try {
        const updates = await getTelegramUpdates({ token: config.token, offset, timeout: 25 });
        for (const update of updates) {
          offset = update.update_id + 1;
          const result = await applyTelegramUpdate({ ...paths, config, update });
          console.log(JSON.stringify({ update_id: update.update_id, ...result }));
        }
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
        return;
      }
    }
  });

program
  .command("claims")
  .description("List parsed claims from brain/facts/ and open-questions (Phase 2 index)")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--json", "Print JSON instead of a table")
  .action(async (opts: { dir: string; json?: boolean }) => {
    const dir = resolve(opts.dir);
    const claims = await observeCommand(
      "brain_claims",
      {},
      () => buildClaimsIndex(dir),
      (value) => ({ claimCount: value.length }),
    );
    if (opts.json) {
      console.log(JSON.stringify({ dir, claimCount: claims.length, claims }, null, 2));
      return;
    }
    console.log(`Claims: ${claims.length} (${dir})\n`);
    for (const c of claims) {
      const flag = c.status === "confirm" ? "[CONFIRM] " : "";
      console.log(`${c.path}:${c.line}  ${flag}${c.text.slice(0, 100)}`);
      if (c.section) console.log(`  § ${c.section}`);
    }
  });

program
  .command("search")
  .description("Search brain/: ranked claims first, then other markdown hits")
  .argument("<query>", "Search terms")
  .option("--dir <path>", "Brain root directory", ".")
  .option("--json", "Print full JSON (claims with scores)")
  .action(async (query: string, opts: { dir: string; json?: boolean }) => {
    const dir = resolve(opts.dir);
    const result = await observeCommand(
      "brain_search",
      { query },
      () => searchBrainWithClaims(dir, query),
      (value) => ({
        claimCount: value.claims.length,
        hitCount: value.hits.length,
        truncated: value.truncated,
      }),
    );
    if (opts.json) {
      console.log(JSON.stringify({ dir, ...result }, null, 2));
      return;
    }
    console.log(`Query: ${result.query}\n`);
    if (result.claims.length > 0) {
      console.log("Claims (ranked):");
      for (const c of result.claims) {
        const flag = c.status === "confirm" ? "[CONFIRM] " : "";
        console.log(`  score=${c.score}  ${c.path}:${c.line}  ${flag}${c.text.slice(0, 120)}`);
      }
      console.log("");
    }
    const extra = result.hits.filter(
      (h) => !result.claims.some((c) => c.path === h.path && c.line === h.line),
    );
    if (extra.length > 0) {
      console.log("Other hits:");
      for (const h of extra.slice(0, 15)) {
        console.log(`  ${h.path}:${h.line}  ${h.text.slice(0, 120)}`);
      }
    }
    if (result.truncated) console.log("\n(truncated at 50 hits)");
  });

program
  .command("brief")
  .description("Print a token-bounded context pack for agents")
  .option("--dir <path>", "Brain root directory", ".")
  .action(async (opts: { dir: string }) => {
    const text = await observeCommand(
      "brain_brief",
      {},
      () => buildBriefFromDir(resolve(opts.dir)),
      (value) => summarizeToolPayload(value, false),
    );
    console.log(text);
  });

program
  .command("extract-url")
  .description("Extract suggested brain fields from a public website")
  .argument("<url>", "https:// marketing or docs page")
  .option("--json", "Print full extract JSON")
  .option("--multipage", "Scan extra same-site pages (heuristic)")
  .option("--deep", "LLM picks extra pages (requires API key; falls back to heuristic)")
  .option("--init <dir>", "Write full agent KB (brain setup) using extracted fields")
  .option("--no-engram", "With --init, skip Engram files")
  .action(
    async (
      url: string,
      opts: { json?: boolean; multipage?: boolean; deep?: boolean; init?: string; engram?: boolean },
    ) => {
      const mode = resolveExtractMode(opts);
      const extract = await observeCommand(
        "brain_extract_url",
        { host: traceHost(url), mode },
        () => extractBrainFromWebsiteUrl(url, { mode }),
        (value) => ({
          ok: true,
          method: value.method,
          scanMode: value.scanMode,
          pageCount: value.pagesFetched.length,
          warningCount: value.warnings.length,
        }),
      );
      if (opts.init) {
        const input = mergeExtractIntoBrain(EMPTY_BRAIN_INPUT, extract, "replace") as BrainInput;
        const target = resolve(opts.init);
        const result = await setupAgentKnowledgeBase(target, input, { engram: opts.engram });
        console.log(printSetupSummary(result));
        console.log(`\n${reviewAfterExtractText()}`);
        return;
      }
      if (!opts.json) {
        console.log(reviewAfterExtractText());
        console.log("");
      }
      if (opts.json) {
        console.log(JSON.stringify(extract, null, 2));
        return;
      }
      console.log(JSON.stringify(extract.suggested, null, 2));
      for (const w of extract.warnings) console.log(`\nNOTE: ${w}`);
    },
  );

program
  .command("fill-gaps")
  .description("Suggest draft answers for open questions (does not write brain/ until you edit)")
  .option("--dir <path>", "Load draft from brain/ on disk", ".")
  .option("--json", "Print GapFillResult JSON")
  .action(async (opts: { dir: string; json?: boolean }) => {
    const result = await observeCommand(
      "brain_fill_gaps",
      {},
      async () => suggestGapFills(await loadBrainInputFromDir(resolve(opts.dir))),
      (value) => ({
        ok: true,
        suggestionCount: value.suggestions.length,
        warningCount: value.warnings.length,
      }),
    );
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      for (const s of result.suggestions) {
        console.log(`Q: ${s.question}`);
        console.log(`A (${s.source}): ${s.draftAnswer}`);
        console.log("");
      }
      for (const w of result.warnings) console.log(`NOTE: ${w}`);
    }
    console.log("\nEdit brain/open-questions.md or re-run wizard, then: brain validate --dir .");
  });

program
  .command("quickstart")
  .description("Plain text setup steps (readable in any terminal)")
  .action(() => {
    console.log(quickstartText());
  });

program
  .command("guide")
  .description("Print path to getting started doc")
  .action(() => {
    const localGuide = fileURLToPath(new URL("../../../docs/01-first-brain.md", import.meta.url));
    console.log("Studio: https://github.com/m-qm/project-brain/blob/main/apps/web/public/learn/12-what-you-sell.md");
    console.log("Install: https://github.com/m-qm/project-brain/blob/main/apps/web/public/learn/01-first-brain.md");
    if (existsSync(localGuide)) console.log(`Local: ${localGuide}`);
  });

loadProjectEnv(resolve(".env"));
loadProjectEnv(resolve(".env.local"));

program.parse();

/** Fill empty variables from a local env file. Existing variables stay as they are. */
function loadProjectEnv(path: string): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}
