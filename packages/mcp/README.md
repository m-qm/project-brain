# `@agentkbase/mcp`

An [MCP](https://modelcontextprotocol.io) server for one Agent KBase `brain/` directory. It reads the brain your agent answers from, and, only when you start it with the write flag, it lets an agent **propose** a fact that a person then confirms.

```bash
npx -y @agentkbase/mcp                     # read-only
BRAIN_WRITE=1 npx -y @agentkbase/mcp       # reads, and can propose and confirm facts
BRAIN_WRITE=1 BRAIN_ACTOR=telegram:601334941 npx -y @agentkbase/mcp   # writes as that person
```

It works on any brain: the one in this repo, a client's, or a personal one. Point it with `BRAIN_DIR`, or pass `dir` on a call, or start it inside the repo that holds `brain/` (the server walks up to 8 parents until it finds `brain/AGENTS.md`).

```jsonc
// .cursor/mcp.json
{
  "mcpServers": {
    "agentkbase": {
      "command": "npx",
      "args": ["-y", "@agentkbase/mcp"],
      "env": { "BRAIN_DIR": "/Users/you/my-brain", "BRAIN_WRITE": "1", "BRAIN_ACTOR": "mcp:local" }
    }
  }
}
```

## Read tools

| Tool | What it returns |
|------|-----------------|
| `brain_brief` | The context pack: `AGENTS.md`, project facts, open questions, story index. Same text as `brain brief`. |
| `brain_validate` | `{ ok, status, openQuestions, pendingDrafts, issues }`; status is `failed`, `draft` or `ready`. |
| `brain_list` | Markdown files under `brain/`. Drafts are not knowledge and are left out. |
| `brain_read` | One file under `brain/`, including a draft when you ask for its path. |
| `brain_search` | Ranked claims from `brain/facts/` and open questions, then substring hits. |
| `brain_eval` | Checks a draft against the facts (invented prices, provable claims). Writes nothing. |
| `brain_open_questions` | Open questions from `brain/open-questions.md`. Not facts. |

Every read tool is marked read-only. All of them take the same optional `dir`.

## Writing: a proposal, then a yes

Writing is **off by default**. Started without `BRAIN_WRITE=1` (or `--write`), the server registers the seven read tools and nothing else, so an MCP wired into a brain cannot change it by accident. Set `BRAIN_WRITE=1` (also `true`, `yes`, `on`) or pass `--write` when you want the write tools.

The rules the server enforces:

1. **An agent never writes a fact.** It proposes one. The proposal is a file in `brain/drafts/` carrying the `[CONFIRM]` marker, the exact words it came from, and the file or conversation it came from.
   The proposal also says whether the brain could check it: `checked: source` when the quote is really in the file the source names, `checked: none` when there is no file to read (a call, a message, a price only the owner knows). A quote that is not in the file it cites is refused before a person is asked. Checked still means a draft: the check removes the doubt about the quote, never the yes.
2. **Nothing reaches `brain/facts/` without a person's explicit yes.** `brain_confirm_draft` takes the draft and records which owner confirmed it. It is the only tool that writes a fact.
3. **What enters is validated.** The fact goes in with the format from [FACT-FORMAT.md](../../FACT-FORMAT.md), and the same validator `brain validate` runs. If it does not pass, the file is put back exactly as it was and the draft stays open.
4. **An existing fact is never overwritten.** If the brain already says the same thing, the write stops and nothing is touched. A correction is a new fact that supersedes the old one; this server does not do that yet.
5. **Every write returns a diff**, so a person can see what changed and why before committing it.

The server writes files and stops. **It does not run git, commit, or push.** The commit is yours, so nothing enters the history without you looking at it.

## Who can do what

Writing is a role, not a switch. Three roles, the smallest set that covers the job:

| Role | Can |
|------|-----|
| `reader` | search and read. The default, for everyone. |
| `editor` | also propose a draft, and reword one. |
| `owner` | also confirm or reject a draft, and change this table. |

The table is `brain/access.md`, in the brain. An identity is whatever the transport can vouch for, as `scheme:value`: `telegram:601334941`, `web:someone@example.com`, `mcp:local`.

```markdown
| identity                | role   | note                          |
| ----------------------- | ------ | ----------------------------- |
| telegram:000000000      | owner  | the owner, their Telegram id  |
| web:persona@example.com | editor | someone who proposes          |
| mcp:local               | owner  | the machine that runs the MCP |
```

**Where the file lives depends on the brain.** In a brain in a public repository, `brain/access.md` stays out of git (this repo gitignores it) because the ids are real people; the shape ships as `brain/access.example.md`, so the first step is `cp brain/access.example.md brain/access.md` and put the real ids in. In a private client brain, version the real table: the history of who could write is exactly what you want to keep. Either way the server reads `brain/access.md` and nothing else.

* **No row, or no identity, is a reader.** Access is never granted by leaving a row out.
* **No table at all** means the identity that started the process (`BRAIN_ACTOR`, `mcp:local` by default) is the only owner, so a brain on one machine keeps working without a table.
* `BRAIN_WRITE=1` turns the write tools on for the process; it does not grant a role. Both are needed.
* **The identity comes from the process, never from a tool argument.** A model cannot pass its own identity or promote itself; a transport that verified a person sets `BRAIN_ACTOR` for the process it starts. A malformed `BRAIN_ACTOR` matches no row, so it reads as a reader rather than falling back to the local owner.
* `brain_confirm_draft` records the caller's identity as `approved_by`. It is not free text.
* The table refuses to leave the brain with no owner.

### Tools

```
brain_propose_fact({ dir?, statement, quote, source, category, origin?, target? })
  → { dir, ok, draft, warnings, diff }
```

`statement` is the one sentence an agent may repeat; `[CONFIRM]` is added for you. `quote` is the exact words from the source that support it. `source` is a `brain/` or `docs/` path (optionally `#anchor`) or a ref such as `telegram:2026-12-29T10:00`, `email:<message-id>`, `call:2026-12-10`. `category` is one of `identity`, `product`, `offer`, `pricing`, `client`, `process`, `policy`, `voice`. `origin` is where the proposal came from when that is not the source. `target` is the facts file to write to, `brain/facts/project.md` by default. `warnings` flags a quote the source does not contain and a statement the brain already holds, before anyone tries to confirm.

```
brain_list_drafts({ dir?, status?, checked? })
  → { dir, status, count, drafts[{ n, id, status, created, origin, target, category, statement, quote, path, checked, proposedBy }] }
```

Pending drafts first, numbered from 1. Only pending drafts are numbered. `checked` filters to the drafts the brain could check (`true`) or the ones only a person can confirm (`false`).

```
brain_confirm_draft({ dir?, id? | n?, statement?, dryRun? })
  → { dir, ok, dryRun, fact, draft, why, validation, warnings, diff, draftDiff }
```

Owner only. Who approved is the caller's identity, taken from `BRAIN_ACTOR`, and it is written to the draft as `approved_by`. `dryRun: true` returns the diff and the record that would be written, without writing. On a clash it returns `{ ok: false, reason: "duplicate", existing }`; on a validation failure `{ ok: false, reason: "invalid", issues }` with the file restored.

```
brain_reword_draft({ dir?, id? | n?, statement })
  → { dir, ok, draft, note, diff }
```

Replaces the wording of a pending draft and shows it again. Only the draft changes.

```
brain_reject_draft({ dir?, id? | n?, reason? })
  → { dir, ok, draft, note, diff }
```

Marks a draft rejected and keeps it for the record. Nothing is written to `brain/facts/`.

```
brain_list_roles({ dir? })
  → { dir, exists, roles, rows, problems, you }
```

The table as it is, with any broken row reported (a bad identity, an unknown role, a duplicate) and which role the caller has. Read-only.

```
brain_set_role({ dir?, identity, role?, note?, remove? })
  → { dir, ok, changed, rows, you, diff }
```

Owner only. Adds, changes or removes one row and returns the diff. Refuses a change that would leave the brain with no owner.

### The commands a person types

The same five moves have short commands, so a chat (Telegram, or any client relaying one) can drive the drafts without an agent translating:

| Command | Does |
|---------|------|
| `borradores` | Lists pending drafts, numbered, each marked `[comprobado]` or `[sin comprobar]` |
| `ver N` | One draft in full: the proposed fact, whether it was checked, the source words, the file it came from |
| `ok N` | Confirms, if the person is an owner: validates format and source, checks the clash with an earlier fact, and only then writes |
| `no N` | Drops the draft |
| `cambia N <texto nuevo>` | Replaces the draft's wording and shows it again, writing nothing |

Numbers refer to the **last listing**, so a new listing renumbers. The server stores that order in `brain/drafts/.listing.json` when it lists, and resolves `n` against it, never against a fresh scan: a number can only ever mean the draft the person saw under it. Anything that is not one of these commands is conversation, not a command.

The parser lives in `@agentkbase/core` (`parseDraftCommand`), so a transport can decide what is a command before it reaches a model.

## On disk

```
brain/drafts/
  D-20261229T161500-ab12.md   one proposal: [CONFIRM], checked or not, and its provenance
  .listing.json               the order of the last listing (gitignored)
brain/access.md               the role table (gitignored in this public repo)
brain/access.example.md       the shape to copy it from
```

A draft is front matter plus the bullet a person reads:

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
checked: source
proposed_by: telegram:000000000
---

# Draft D-20261229T161500-ab12

> A proposal, not knowledge yet. `brain_confirm_draft` turns it into a fact after the owner says yes; `brain_reject_draft` drops it.
> Checked: the quote is in docs/offer.md.

- The studio lamp is 180 euros, quoted after a call. [CONFIRM]
```

`brain/drafts/` is deliberately not knowledge: `brain_list`, `brain_search`, `brain_read`, `brain_eval`, the claims index, the brief and `brain validate` all skip it, so a pending proposal cannot be quoted as a fact, cannot become an open question, and cannot turn a ready brain into a draft one. The same goes for `brain/access.md` and its example: they are configuration, not something about the business. Confirm a draft and the same content moves into `brain/facts/`, where every read tool sees it.

## Not in this version

* No git: the server writes the file, you commit it.
* No corrections: a fact that changes is a new fact with `supersedes`, and the old one set to `superseded`. That flow is not here yet, so a changed fact is refused as a clash instead of half-applied.
* No editing or deleting an existing fact, ever.
* No hosted/remote writing: the write tools are for a brain on the machine that runs the server.
* No per-call identity: one process is one identity. A transport that serves several people must start the server (or call the same core functions) per verified identity.

## Tests

```bash
pnpm --filter @agentkbase/mcp build
cd packages/mcp && node --test test/*.test.mjs
```
