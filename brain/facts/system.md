# System facts — how this repo works

Facts about the codebase itself: commands, architecture, conventions, gotchas, where things live.
Every one is `confidence: confirmed` because the quote is in the file the source names, so
`brain validate` re-checks it on every run. A record here is knowledge; a proposal an agent makes
lives in `brain/drafts/` until an owner confirms it.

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
  quote: ""brain": "node ./packages/cli/dist/index.js""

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
  quote: ""test": "pnpm run build && node --test test/*.test.mjs""

- `brain validate` exits with code 2 for a draft brain unless `--allow-draft` is passed.

  id: F-0004
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: packages/cli/src/index.ts
  quote: "if (!opts.allowDraft) process.exitCode = 2;"

- The MCP may propose a fact, and there is exactly one path by which a proposal becomes knowledge.

  id: F-0005
  date: 2026-12-29
  category: process
  confidence: confirmed
  status: active
  source: packages/mcp/src/drafts.ts
  quote: "Facts the MCP server may *propose*, and the one path by which a proposal"

- `brain_confirm_draft` turns a draft into a fact, and only an owner can call it.

  id: F-0006
  date: 2026-12-29
  category: process
  confidence: confirmed
  status: active
  source: packages/mcp/src/index.ts
  quote: "Turn one draft into a fact, and only after the owner's explicit yes."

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

- The MCP reads through `@agentkbase/core`, and its write tools exist only when the server is started with `BRAIN_WRITE=1`.

  id: F-0010
  date: 2026-12-29
  category: process
  confidence: confirmed
  status: active
  source: .cursor/rules/project-brain.mdc
  quote: "Its write tools (propose a draft, confirm with an owner's yes) exist only when the server starts with `BRAIN_WRITE=1`"

- Search ranks claims with BM25 and boosts facts by 1.3 while penalizing unconfirmed claims by 0.8.

  id: F-0011
  date: 2026-12-28
  category: product
  confidence: confirmed
  status: active
  source: packages/core/src/claims.ts
  quote: "boost: (c.path.startsWith("brain/facts/") ? 1.3 : 1) * (c.status === "confirm" ? 0.8 : 1)"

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
  quote: "action: level === "high" ? "answer" : "ask_human","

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

- A fact the brain can check is still a draft: the check only says the quote is in the file, and an owner's yes writes it.

  id: F-0016
  date: 2026-12-29
  category: policy
  confidence: confirmed
  status: active
  source: FACT-FORMAT.md
  quote: "It decides nothing: a checked draft is still a draft, and an owner's yes is still the only thing that writes it."

- Who may read, propose and confirm is `brain/access.md`, and an identity with no row there is a reader.

  id: F-0017
  date: 2026-12-29
  category: policy
  confidence: confirmed
  status: active
  source: brain/AGENTS.md
  quote: "Who may read, propose and confirm is `brain/access.md`: `reader`, `editor`, `owner`. No row is a reader."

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
  quote: ""prebuild": "node scripts/embed-company-brain.mjs && node scripts/copy-docs.mjs""

- The monorepo build runs the four package builds before the web production build.

  id: F-0023
  date: 2026-12-28
  category: process
  confidence: confirmed
  status: active
  source: package.json
  quote: ""build": "pnpm run build:packages && node scripts/web-production-build.mjs""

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
  quote: ""build": "tsc""

- A brain search skips `brain/drafts/` and `brain/access.md`, so a draft nobody confirmed cannot come back as an answer.

  id: F-0027
  date: 2026-12-29
  category: process
  confidence: confirmed
  status: active
  source: packages/core/src/brain-files.ts
  quote: "Knowledge reads (brief, search, claims, validate) skip both"

- A quote that is missing from the cited file is refused when the fact is proposed, before a person is asked.

  id: F-0028
  date: 2026-12-29
  category: process
  confidence: confirmed
  status: active
  source: packages/core/src/capture.ts
  quote: "the quote is not in ${path}; cite the words that are."

- The role table refuses a change that would leave the brain with no owner.

  id: F-0029
  date: 2026-12-29
  category: policy
  confidence: confirmed
  status: active
  source: packages/core/src/roles.ts
  quote: "That would leave the brain with no owner. Give someone else the owner role first."
