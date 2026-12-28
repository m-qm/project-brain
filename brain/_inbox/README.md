# Pending facts

Facts an agent proposed but nobody approved yet. `brain capture` writes here when it cannot check
the claim against a file: a price, a promise to a client, a decision taken in a conversation.

- One file, `pending.md`. Each record is the normal fact format (`FACT-FORMAT.md`) with
  `confidence: confirm`, a `[CONFIRM]` marker and a named `owner`.
- Nothing here is an answer. Search, `brief` and the MCP tools skip this folder; only
  `brain inbox` and `brain promote` read it.
- `brain promote <id> --by <name>` moves a record into `brain/facts/`, drops the marker and records
  the approver as `owner`. The commit is the record of who approved what.
- Ids are unique across `brain/facts/` and this folder, so a pending fact keeps its id when it is
  promoted.
