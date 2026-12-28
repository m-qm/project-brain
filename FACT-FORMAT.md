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
| `id` | yes | `F-0001` upwards, unique across `brain/facts/` and `brain/_inbox/`. Ids never change: corrections point at them. |
| `date` | yes | `YYYY-MM-DD`, a real date, not in the future. The day the fact was recorded. |
| `category` | yes | `identity`, `product`, `offer`, `pricing`, `client`, `process`, `policy` or `voice`. |
| `confidence` | yes | `confirmed` or `confirm`. See below. |
| `status` | yes | `active`, `superseded` or `retired`. |
| `source` | yes | A repo path (`brain/...`, `docs/...`, or code such as `packages/core/src/ask.ts`, optionally `#anchor`), or a ref like `telegram:2026-12-15T12:10`, `email:<message-id>`, `commit:4f68036`, `call:2026-12-10`. |
| `quote` | yes | Verbatim words from the source that support the statement, in double quotes. |
| `owner` | no | The person who confirms or approves it. Required for every `confirm` fact, and for a `confirmed` fact whose source is not a file the validator can read. |
| `supersedes` | no | Id of the fact this one replaces. |
| `retired_on` | no | `YYYY-MM-DD`, only when `status: retired`. |

Unknown keys are errors, so a typo cannot silently drop a field.

## Two tiers: what an agent may write by itself

The agent does not wait for a person to type every fact. It writes, and the format decides which door
the fact goes through. Verified facts enter `brain/facts/` without approval; anything the validator
cannot check waits in `brain/_inbox/` with an owner until a person approves it.

| Tier | `confidence` | Source | Where it lands | Who approves |
|------|--------------|--------|----------------|--------------|
| Verified: commands, architecture, conventions, gotchas, where things live | `confirmed` | A file in this repo, and the quote is in it | `brain/facts/` | Nobody: `brain validate` checks it |
| Pending: a price, a promise to a client, a decision from a meeting | `confirm` | A chat message, a call, a file that does not exist yet | `brain/_inbox/pending.md` | The named `owner`, with `brain promote` |

An agent writes both with `brain capture`, which never asks a question it can answer from the code:

```bash
# Verified: the quote is in the file, so it is checkable and enters now
brain capture --statement "The queue stays outside brain/." \
  --source packages/core/src/queue.ts --quote "The queue stays outside brain/." \
  --category policy

# Pending: nobody can check it, so it waits with an owner
brain capture --statement "Setup is quoted after a start call; there is no public price." \
  --source telegram:2026-12-28T09:47 --quote "te lo cotizo tras la llamada" \
  --category pricing --owner mireia

brain inbox                       # what is waiting
brain promote F-0102 --by mireia  # a person says yes; it enters brain/facts/
```

Rules the loop enforces:

- A fact whose `source` is a file and whose `quote` is in that file is `confirmed` and lands in
  `brain/facts/`. A quote that is not in the cited file is refused, not parked: that is a mistake,
  not a fact waiting for a person.
- A fact nobody can check needs an `owner` before it is stored at all, and it keeps `[CONFIRM]`.
- Search reads `brain/facts/` and `brain/open-questions.md`, never `brain/_inbox/`: an unapproved
  fact cannot be repeated to anyone.
- Promotion is a person's act and lands in git, so the commit records who approved what and when.
- Duplicates are reported and skipped: `brain capture` compares the statement against every fact,
  every legacy bullet and everything already in the inbox.

## What the validator checks

Run `pnpm brain validate --dir .` from the repo root (or `--dir ./examples/fictional-saas-brain`).
Errors:

- missing, unknown or repeated field; `id` not `F-0001`-shaped; duplicate `id`
- `date` not a real calendar date, or in the future; `retired_on` missing on a retired fact, present on any other, or before `date`
- `category` outside the list; `confidence` outside `confirmed` / `confirm`
- `confidence: confirm` without a `[CONFIRM]` marker in the statement, or a marker with `confirmed`
- `source` that is neither a repo path nor a `scheme:value` ref
- `quote` missing, too short to verify (under 6 chars) or over 400 chars
- `quote` not found in the file named by `source` (whitespace and case are ignored; the record's own metadata lines are ignored, so a fact cannot cite itself)
- `owner` missing on a `confirm` fact, or on a `confirmed` fact whose source is not a file the validator can read
- a `confirmed` fact whose source file does not exist outside `brain/` and `docs/` (a verified fact must cite something real)
- a record in `brain/_inbox/` that is `confirmed`, not `active`, or carries `supersedes`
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
| `confirmed` | no `[CONFIRM]` | A person approved it, or the validator checked it against the file its source names. |
| `confirm` | `[CONFIRM]` | Proposed, not approved. Drafts must mark it and ask the owner. |

`brain/facts/` still holds the `[CONFIRM]` marker in the bullet, so drafts keep marking it, and
`brain validate` fails a record where the field and the marker disagree.

## Corrections, forgetting, undo

A correction does not edit a fact in place: it opens a substitution.

1. The old fact becomes `status: superseded` (its text stays, so old drafts can be traced).
2. A new fact gets a new `id`, a new `date`, and `supersedes: F-0001`.

Forgetting (`/olvida`) is `status: retired` plus `retired_on: YYYY-MM-DD`. A retired fact stays in
git and leaves the prompt. Nothing is deleted, so `git revert` undoes any of it.

## What the distiller produces

The distiller does not write into `brain/`. It proposes a record, the queue holds it outside
`brain/`, and the owner's tap turns the proposal into a commit. `brain capture` is the other door:
it writes the record the agent already checked. A proposal carries exactly the fields above, in this
shape:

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
- `quote` is checked against a file inside the repo. For `telegram:` or `email:` sources the quote
  is trusted until the queue keeps a copy of the message it cites, so those facts name an `owner`.
- Nothing enforces that ids are unique across branches before merge; a merge conflict is the signal.
