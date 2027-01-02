# Fact format (provenance records)

How a fact in `brain/facts/` says where it came from. This is the contract between the
distiller (which proposes facts) and the brain (which keeps them), and the validator that
`brain validate` runs enforces it.

Status: v0.1, additive. Plain bullets keep working; records are what new facts use.

## The block

A fact is one bullet an agent may repeat, followed by indented `key: value` lines:

```markdown
## Ground truth

- The setup is quoted after a start call; there is no public price.

  id: F-0001
  date: 2026-12-15
  category: offer
  confidence: confirmed
  status: active
  source: brain/facts/project.md#mission
  quote: "quoted after a start call"
```

The bullet is a normal markdown bullet, so `brief`, `eval`, the claims index and the MCP tools
read it exactly as before. The metadata lines are not bullets, so the claims parser skips them.

## Fields

| Field | Required | Rule |
|-------|----------|------|
| statement | yes | The bullet. One sentence, up to 400 chars, the words an agent may say. |
| `id` | yes | `F-0001` upwards, unique across `brain/facts/`. Ids never change: corrections point at them. |
| `date` | yes | `YYYY-MM-DD`, a real date, not in the future. The day the fact was recorded. |
| `category` | yes | `identity`, `product`, `offer`, `pricing`, `client`, `process`, `policy` or `voice`. |
| `confidence` | yes | `confirmed` or `confirm`. See below. |
| `status` | yes | `active`, `superseded` or `retired`. |
| `source` | yes | `brain/...` or `docs/...` path (optionally `#anchor`), or a ref like `telegram:2026-12-15T12:10`, `email:<message-id>`, `commit:4f68036`, `call:2026-12-10`. |
| `quote` | yes | Verbatim words from the source that support the statement, in double quotes. |
| `depends_on` | no | Ids of the facts this one rests on: `F-0002, F-0003`. |
| `invalidated_on` | no | `YYYY-MM-DD`, only when a fact it depends on was revoked. See below. |
| `supersedes` | no | Id of the fact this one replaces. |
| `retired_on` | no | `YYYY-MM-DD`, only when `status: retired`. |

Unknown keys are errors, so a typo cannot silently drop a field.

## What the validator checks

Run `pnpm brain validate --dir .` from the repo root (or `--dir ./examples/fictional-saas-brain`).
Errors:

- missing, unknown or repeated field; `id` not `F-0001`-shaped; duplicate `id`
- `date` not a real calendar date, or in the future; `retired_on` missing on a retired fact, present on any other, or before `date`
- `category` outside the list; `confidence` outside `confirmed` / `confirm`
- `confidence: confirm` without a `[CONFIRM]` marker in the statement, or a marker with `confirmed`
- `source` that is neither a `brain/`/`docs/` path nor a `scheme:value` ref
- `quote` missing, too short to verify (under 6 chars) or over 400 chars
- `quote` not found in the file named by `source` (whitespace and case are ignored; the record's own metadata lines are ignored, so a fact cannot cite itself)
- `supersedes` pointing at an id that does not exist, at itself, at a fact that is not `superseded`, or two facts superseding the same id
- a fact that supersedes another must itself be `active`
- `depends_on` with a malformed id, an empty list, a repeated id, or the fact's own id
- `depends_on` pointing at an id that is not a fact in `brain/facts/`, or a loop of facts depending on each other
- a fact that depends on a revoked (`retired`) or invalidated fact without being `retired` or carrying `invalidated_on`
- `invalidated_on` without `depends_on`, on a `retired` fact, not a real date, in the future, before `date`, before the fact it depends on stopped being usable, or when nothing it depends on is revoked or invalidated

Warnings:

- a source file that does not exist (the quote cannot be checked)
- a `superseded` fact nothing points at
- a fact that depends on a `superseded` fact (point at the replacement instead)
- a fact that depends on a `[CONFIRM]` fact
- a summary line naming every blocked fact (`Blocked: F-0001, F-0004 …`)
- legacy bullets with no metadata block, reported once as a count, only when at least one record exists

The last one keeps adoption gradual: a brain that has not started using records stays silent, and a
half-migrated brain gets one line telling it how many facts are left.

## Confidence, in the owner's words

This mirrors the rule the product already runs on: an agent saves only what it does not assert to
anyone, and a person confirms anything said to a customer.

| `confidence` | Statement carries | Meaning |
|--------------|-------------------|---------|
| `confirmed` | no `[CONFIRM]` | A person approved it, or it comes from a source the owner already published. |
| `confirm` | `[CONFIRM]` | Proposed, not approved. Drafts must mark it and ask the owner. |

`brain/facts/` still holds the `[CONFIRM]` marker in the bullet, so drafts keep marking it, and
`brain validate` fails a record where the field and the marker disagree.

## Corrections, forgetting, undo

A correction does not edit a fact in place: it opens a substitution.

1. The old fact becomes `status: superseded` (its text stays, so old drafts can be traced).
2. A new fact gets a new `id`, a new `date`, and `supersedes: F-0001`.

Forgetting (`/olvida`) is `status: retired` plus `retired_on: YYYY-MM-DD`. A retired fact stays in
git and leaves the prompt. Nothing is deleted, so `git revert` undoes any of it. Forgetting a fact
other facts rest on is a revocation: `brain validate` then fails those facts until someone answers
them (next section).

## Dependencies and revocation

A fact can say which other facts it rests on. That is how a revocation reaches the facts built on
top of it: revoke the price, and the proposal that quotes it stops being repeatable.

```markdown
- The setup is quoted after a start call; there is no public price.

  id: F-0004
  date: 2026-12-15
  category: pricing
  confidence: confirmed
  status: active
  source: brain/facts/project.md#offer
  quote: "quoted after a start call"
  depends_on: F-0001
```

Two fields, one rule.

1. `depends_on` lists the ids this fact rests on. A fact that declares it is only as good as the
   facts under it.
2. Revoking one of those (`status: retired` plus `retired_on`) makes every fact above it unusable.
   `brain validate` fails those facts, names the one that took them down, and says what to do:

       ERROR: brain/facts/offer.md:12 fact `F-0007` depends on `F-0004`, which was revoked on 2026-12-20; set `invalidated_on: YYYY-MM-DD` on `F-0007` or retire it.

   The owner has two answers: retire the dependent fact too (it no longer holds), or keep its text
   and record the day it stopped being true:

   ```markdown
     invalidated_on: 2026-12-21
   ```

   That is the second field. It marks the fact as out of use without deleting what was believed
   before: `status` stays `active`, so the text, the source and the quote stay auditable.

The chain carries. If `F-0007` is invalidated, anything with `depends_on: F-0007` is blocked too,
however long the chain is. `invalidated_on` cannot predate the fact itself, or the day the fact it
depends on stopped being usable.

What the readers do with it:

- `brain validate` reports every blocked fact once (`Blocked: F-0004, F-0007`) and fails the ones
  nobody has answered.
- `brain search`, `brain ask` and the MCP search tools stop offering retired and invalidated facts,
  so an agent asks a person instead of repeating a fact that no longer holds.
- `brain claims` still lists them, flagged `[INVALIDATED]`, so the file stays auditable.
- `brain brief` shows the record as written, `invalidated_on` included.

What it does not do yet: nothing infers dependencies for you. A fact declares its own `depends_on`,
and the validator only checks that what it declares exists, makes sense and has been answered.

## What the distiller produces

The distiller does not write into `brain/`. It proposes a record, the queue holds it outside
`brain/`, and the owner's tap turns the proposal into a commit. A proposal carries exactly the
fields above, in this shape:

```json
{
  "statement": "The setup is quoted after a start call; there is no public price.",
  "id": "F-0001",
  "date": "2026-12-15",
  "category": "offer",
  "confidence": "confirmed",
  "status": "active",
  "source": "brain/facts/project.md#mission",
  "quote": "quoted after a start call"
}
```

`renderFactRecord()` in `@agentkbase/core` turns that object into the markdown block above, and
`parseFactRecordsFromMarkdown()` reads a block back, so the queue and the file share one format.
`validateFactFormatInDir()` is what `brain validate` calls.

## A real record from this repo

From `brain/facts/project.md`, once the owner records it:

```markdown
- A price, client, ranking or result that is not in the facts is cut or marked [CONFIRM]; nothing goes live without a human yes.

  id: F-0001
  date: 2026-12-15
  category: policy
  confidence: confirmed
  status: active
  source: brain/facts/project.md#ground-truth
  quote: "A price, client, ranking, or result not in facts is cut or marked `[CONFIRM]`"
```

## Open in v0.1

- No claim index yet: the records are readable, but nothing ranks them by `category` or `date`.
- `quote` is checked against a file inside the brain. For `telegram:` or `email:` sources the quote
  is trusted until the queue keeps a copy of the message it cites.
- Nothing enforces that ids are unique across branches before merge; a merge conflict is the signal.
- `depends_on` is declared by hand. Nothing proposes the dependency graph, and nothing checks a
  fact's dependencies against a new version of the fact it rests on: a correction opens a new id
  (`supersedes`), and the facts above it keep pointing at the old one until someone updates them.
  `brain validate` warns when that happens.
