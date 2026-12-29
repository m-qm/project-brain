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
| `source` | yes | A path inside the repo (`brain/...`, `docs/...`, or code such as `packages/core/src/ask.ts`, optionally `#anchor`), or a ref like `telegram:2026-12-15T12:10`, `email:<message-id>`, `commit:4f68036`, `call:2026-12-10`. |
| `quote` | yes | Verbatim words from the source that support the statement, in double quotes. |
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
- `source` that is neither a path inside the repo nor a `scheme:value` ref, or a path that climbs out of the repo with `..`
- `quote` missing, too short to verify (under 6 chars) or over 400 chars
- `quote` not found in the file named by `source` (whitespace and case are ignored; the record's own metadata lines are ignored, so a fact cannot cite itself)
- `supersedes` pointing at an id that does not exist, at itself, at a fact that is not `superseded`, or two facts superseding the same id
- a fact that supersedes another must itself be `active`

Warnings:

- a source file that does not exist (the quote cannot be checked)
- a `superseded` fact nothing points at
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

## Drafts: the proposal, before the record

An agent that can write through the MCP still never writes a fact. It proposes one, and the
proposal is a file in `brain/drafts/`, never in `brain/facts/`:

```markdown
---
draft: D-20261229T161500-ab12
status: draft
created: 2026-12-29T16:15:00Z
origin: telegram:2026-12-29T10:00
target: brain/facts/project.md
category: pricing
source: docs/offer.md
quote: "quoted after a call"
---

- The studio lamp is 180 euros, quoted after a call. [CONFIRM]
```

A draft carries what the record will need: the statement, the words it came from, the file it
came from, and the `[CONFIRM]` marker.

It also says whether the brain could check it. `checked: source` means the quote really is in the
file the source names, so the machine did the reading; `checked: none` means there is no file to
read (a call, a message, a price only the owner knows). That marker is what a person sees in
`borradores` as `[comprobado]` or `[sin comprobar]`. It decides nothing: a checked draft is still
a draft, and an owner's yes is still the only thing that writes it. A quote that is not in the
file it cites is refused at the proposal, before anyone is asked. Drafts are not knowledge. `brain validate`, the brief, the
claims index, search and `brain_list` all skip `brain/drafts/`, so a pending proposal cannot be
quoted as a fact, cannot count as an open question, and cannot turn a ready brain into a draft one.

A person's yes is the only thing that moves a draft into `brain/facts/`: `brain_confirm_draft`
writes the record above with `confidence: confirmed`, a new `id`, and the yes recorded on the
draft. The write is validated with this format first; if it fails, the facts file is restored and
the draft stays open. A statement the brain already holds is refused rather than written twice.
See [packages/mcp/README.md](packages/mcp/README.md).

## Corrections, forgetting, undo

A correction does not edit a fact in place: it opens a substitution.

1. The old fact becomes `status: superseded` (its text stays, so old drafts can be traced).
2. A new fact gets a new `id`, a new `date`, and `supersedes: F-0001`.

Forgetting (`/olvida`) is `status: retired` plus `retired_on: YYYY-MM-DD`. A retired fact stays in
git and leaves the prompt. Nothing is deleted, so `git revert` undoes any of it.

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
