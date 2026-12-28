# System facts — how this repo works

Facts about the codebase itself: commands, architecture, conventions, gotchas, where things live.
Every one is tier 1 (`confidence: confirmed`): the quote is in the file the source names, so
`brain validate` re-checks it on every run without anyone approving it.

A fact about what the product promises a customer belongs in `project.md`, `distribution.md` or
`offer-limits.md`, not here.

## Commands

- Run the CLI from the repo root through the `pnpm brain` script, which executes the built entry point `packages/cli/dist/index.js`.

  id: F-0001
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: package.json
  quote: "\"brain\": \"node ./packages/cli/dist/index.js\""

- Before a large marketing or architecture edit the repo gate is `pnpm brain validate --dir .` run from the repo root.

  id: F-0002
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: AGENTS.md
  quote: "Use `pnpm brain validate --dir .` and `brain brief` from repo root before large marketing or architecture edits"

- The core test suite builds first and then runs `node --test` over `test/*.test.mjs`.

  id: F-0003
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: packages/core/package.json
  quote: "\"test\": \"pnpm run build && node --test test/*.test.mjs\""

- `brain validate` exits with code 2 for a draft brain unless `--allow-draft` is passed.

  id: F-0004
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: packages/cli/src/index.ts
  quote: "if (!opts.allowDraft) process.exitCode = 2;"

- `brain capture` writes a fact it can check against the repo into `brain/facts/` and parks the rest in `brain/_inbox/`.

  id: F-0005
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: packages/cli/src/index.ts
  quote: "facts it can check against the repo enter brain/facts/"

- `brain promote <id> --by <name>` approves a pending fact: it leaves `brain/_inbox/` and enters `brain/facts/`.

  id: F-0006
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: packages/cli/src/index.ts
  quote: "Approve a pending fact: it leaves brain/_inbox/ and enters brain/facts/"

- Public learn guides are copied into `brain/stories/learn/` for search by `node scripts/sync-learn-stories.mjs`.

  id: F-0007
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: brain/AGENTS.md
  quote: "Copies public learn markdown into `brain/stories/learn/` for search"

## Architecture

- Shared logic lives in `packages/core`, with browser safe exports in `@agentkbase/core/browser`.

  id: F-0008
  date: 2026-12-28
  category: product
  confidence: confirmed
  status: active
  source: .cursor/rules/project-brain.mdc
  quote: "Shared logic lives in `packages/core`; browser safe exports in `@agentkbase/core/browser`."

- The CLI must not duplicate pack logic; the web wizard uses the same validation as `brain validate`.

  id: F-0009
  date: 2026-12-28
  category: product
  confidence: confirmed
  status: active
  source: .cursor/rules/project-brain.mdc
  quote: "CLI must not duplicate pack logic; web wizard uses the same validation as `brain validate`."

- The read-only MCP package calls `@agentkbase/core` for brief, validate and brain file reads, and it does not write `brain/`.

  id: F-0010
  date: 2026-12-28
  category: product
  confidence: confirmed
  status: active
  source: .cursor/rules/project-brain.mdc
  quote: "It does not write `brain/`."

- Search ranks claims with BM25 and boosts facts by 1.3 while penalizing unconfirmed claims by 0.8.

  id: F-0011
  date: 2026-12-28
  category: product
  confidence: confirmed
  status: active
  source: packages/core/src/claims.ts
  quote: "boost: (c.path.startsWith(\"brain/facts/\") ? 1.3 : 1) * (c.status === \"confirm\" ? 0.8 : 1)"

- The retrieval gate's minimum coverage for answering is 0.5 (`MIN_COVERAGE`).

  id: F-0012
  date: 2026-12-28
  category: product
  confidence: confirmed
  status: active
  source: packages/core/src/claims.ts
  quote: "export const MIN_COVERAGE = 0.5;"

- A fact question is answered only when retrieval is high; anything else routes to a person.

  id: F-0013
  date: 2026-12-28
  category: product
  confidence: confirmed
  status: active
  source: packages/core/src/claims.ts
  quote: "action: level === \"high\" ? \"answer\" : \"ask_human\","

- The remote MCP on the web app requires `MCP_API_KEY` in the server env and fails closed without it.

  id: F-0014
  date: 2026-12-28
  category: product
  confidence: confirmed
  status: active
  source: brain/facts/distribution.md
  quote: "server env `MCP_API_KEY` required (fail closed)"

## Conventions

- Every fact carries a provenance block, and `brain validate` fails a fact whose quote is not in the file named by its source.

  id: F-0015
  date: 2026-12-28
  category: policy
  confidence: confirmed
  status: active
  source: FACT-FORMAT.md
  quote: "`quote` not found in the file named by `source`"

- A fact the validator can check against a file enters `brain/facts/` without approval; anything it cannot check waits in `brain/_inbox/` with an owner until a person approves it.

  id: F-0016
  date: 2026-12-28
  category: policy
  confidence: confirmed
  status: active
  source: FACT-FORMAT.md
  quote: "Verified facts enter `brain/facts/` without approval; anything the validator cannot check waits in `brain/_inbox/` with an owner until a person approves it."

- A fact nobody can check names its `owner` in the record, and the validator fails a `confirm` fact without one.

  id: F-0017
  date: 2026-12-28
  category: policy
  confidence: confirmed
  status: active
  source: FACT-FORMAT.md
  quote: "`owner` missing on a `confirm` fact, or on a `confirmed` fact whose source is not a file the validator can read"

- The approval queue stays outside `brain/`.

  id: F-0018
  date: 2026-12-28
  category: policy
  confidence: confirmed
  status: active
  source: packages/core/src/queue.ts
  quote: "The queue stays outside brain/."

- Brain reads accept a path inside `brain/` only: absolute paths and `..` are rejected.

  id: F-0019
  date: 2026-12-28
  category: policy
  confidence: confirmed
  status: active
  source: packages/core/src/brain-files.ts
  quote: "Path must be relative and stay inside brain/."

- A brain search returns at most 50 hits before it truncates.

  id: F-0020
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: packages/core/src/brain-files.ts
  quote: "const MAX_SEARCH_HITS = 50;"

## Gotchas

- `docs/` is a local editing copy of the tutorials and is gitignored; the published copy lives on agentkbase.com/learn.

  id: F-0021
  date: 2026-12-28
  category: policy
  confidence: confirmed
  status: active
  source: .gitignore
  quote: "# Tutorials stay on agentkbase.com/learn. This folder is a local editing copy."

- The web app runs `scripts/embed-company-brain.mjs` and `scripts/copy-docs.mjs` before every build and every start.

  id: F-0022
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: apps/web/package.json
  quote: "\"prebuild\": \"node scripts/embed-company-brain.mjs && node scripts/copy-docs.mjs\""

- The monorepo build runs the four package builds before the web production build.

  id: F-0023
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: package.json
  quote: "\"build\": \"pnpm run build:packages && node scripts/web-production-build.mjs\""

## Where things live

- Product truth for agents lives in `brain/`, and `AGENTS.md` at the repo root points there first.

  id: F-0024
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: AGENTS.md
  quote: "**Product and positioning truth** for agents lives in **`brain/`** — start there."

- Facts live in `brain/facts/` with one topic per file, and new facts carry a provenance block.

  id: F-0025
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: brain/facts/README.md
  quote: "Ground truth for Agent KBase the **product**. One topic per file."

- The CLI entry point is `packages/cli/src/index.ts`, built by `tsc` into `packages/cli/dist/`.

  id: F-0026
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: packages/cli/package.json
  quote: "\"build\": \"tsc\""

- A brain search skips brain/_inbox/, so a fact nobody approved can never come back as an answer.

  id: F-0027
  date: 2026-12-28
  category: policy
  confidence: confirmed
  status: active
  source: packages/core/src/brain-files.ts
  quote: "Skips `brain/_inbox/`: a fact nobody approved is not an answer."

- A quote that is missing from the cited file is refused outright, not parked in the inbox as pending.

  id: F-0028
  date: 2026-12-28
  category: policy
  confidence: confirmed
  status: active
  source: packages/core/src/capture.ts
  quote: "The file is there and the words are not: a wrong quote, not a fact waiting for a person."

- A quote the agent cannot find in the file it cites is not a fact at all.

  id: F-0029
  date: 2026-12-28
  category: policy
  confidence: confirmed
  status: active
  source: packages/core/src/capture.ts
  quote: "the quote is not in ${sourcePath}"
  owner: mireia
