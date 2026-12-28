# Agent instructions — Agent KBase (monorepo)

You are working on **Agent KBase** (`m-qm/project-brain`): open-source business truth in `brain/`, CLI, web wizard, read-only MCP, and optional remote MCP on the site.

## Before you act

Read, in order:

1. `brain/facts/project.md`
2. `brain/facts/distribution.md` and `brain/facts/offer-limits.md`
3. `brain/open-questions.md` — do not guess answers; use `[CONFIRM]` in drafts
4. Relevant `brain/stories/` (including `brain/stories/learn/` as reference docs — not facts until distilled into `facts/`)

## Rules

* Do not state prices, SLAs, rankings, or customer outcomes not listed in `brain/facts/`.
* Public marketing copy must pass the same bar as customers: `brain eval` / company-brain five checks.
* Git is the write path for product truth. MCP does not write `brain/`. Remote hosted profiles export to wizard/`brain.zip`.
* Operator strategy (competitors, pricing experiments) lives outside this repo; do not present it as shipped product.

## Capture what you learn

The agent writes to the brain; it does not wait for a person to type every fact. Two tiers, one
format (`FACT-FORMAT.md`):

* **Verified, enters now.** What you can check in the repo: a command, the architecture, a convention,
  a gotcha you hit, where a thing lives. Run `brain capture` with the file you checked as `source` and
  the exact words as `quote`. If the quote is in that file, the fact lands in `brain/facts/` with
  `confidence: confirmed` and nobody has to approve it: the validator checks it on every run.
* **Pending, waits for a person.** What only the owner knows: a price, who approves a discount, a
  promise made to a client, a decision taken in a meeting. Capture it with `--owner` and a source you
  cannot read from the repo (`telegram:2026-12-28T09:47`). It goes to `brain/_inbox/pending.md` with
  `[CONFIRM]` and stays out of every answer until someone runs `brain promote <id> --by <name>`.

```bash
brain capture --statement "<one sentence an agent may repeat>" \
  --source packages/core/src/ask.ts --quote "<the exact words in that file>" --category process
brain capture --from proposals.json   # several at once
brain inbox                           # what waits for the owner
```

Never write a fact you cannot support with a quote. If you are not sure whether the owner already
decided something, capture it as pending with `--owner`; do not put a guess in `brain/facts/`.

## Commands

```bash
pnpm brain validate --dir .
pnpm brain brief --dir .
pnpm brain claims --dir .          # Phase 2: parsed fact bullets
pnpm brain search "remote MCP" --dir .
pnpm brain ask "Is OAuth shipped?" --dir .   # plan, evidence, gaps, loops (JSON)
pnpm brain eval --dir . --text "draft..."
pnpm brain capture --from proposals.json     # record what you learned (two tiers)
pnpm brain inbox                             # facts waiting for the owner
pnpm brain promote F-0102 --by <name>        # the owner approves one
```

## Sync learn guides into stories

```bash
node scripts/sync-learn-stories.mjs
```

Copies public learn markdown into `brain/stories/learn/` for search; facts stay in `brain/facts/`.
