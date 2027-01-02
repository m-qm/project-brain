# @agentkbase/cli

![Agent KBase: the knowledge base your AI agents read before they speak for you](https://raw.githubusercontent.com/m-qm/project-brain/main/apps/web/public/og/agentkbase-1200x630.png)

The `brain` command: draft a knowledge base for your project from a public site, then check it before an agent reads it.

Facts live as markdown in your repo (`brain/`). The CLI scaffolds them, validates them, and prints a token-bounded brief an agent can paste or read from disk. Part of [Agent KBase](https://agentkbase.com).

## Install

```bash
npm install -g @agentkbase/cli
```

Without a global install:

```bash
npx @agentkbase/cli quickstart
npx @agentkbase/cli setup ./my-studio -n "Studio name" --url https://your-studio.com
```

Node 20 or newer.

## Quick start

```bash
brain setup ./my-studio -n "Studio name" --url https://your-studio.com
brain validate --dir ./my-studio
brain brief --dir ./my-studio
```

`setup` writes `brain/`, the Cursor rules and the Engram config in one step. With `--url` it prefills the facts from your public site and marks anything it could not confirm as `[CONFIRM]`. Nothing is invented silently: clear every `[CONFIRM]` before an agent reads the brain.

## Commands

| Command | What it does |
| --- | --- |
| `brain setup [dir]` | Scaffold `brain/`, Cursor rules and Engram config. `-n` name, `-d` mission, `--url` prefill from a site, `--template studio\|software`, `--no-engram` |
| `brain validate` | Check the brain is ready: no placeholders, no sample data, no open `[CONFIRM]` |
| `brain brief` | Print the context pack an agent reads |
| `brain extract-url <url>` | Read suggested fields from a public page. `--init <dir>` writes the whole brain with them |
| `brain search <query>` | Search `brain/`: ranked claims first, then other markdown hits |
| `brain claims` | List the parsed claims and their `[CONFIRM]` state |
| `brain ask <question>` | Plan an answer from the brain: evidence, gaps, draft. Prints JSON and calls no model |
| `brain eval` | Check a draft against the facts, prices first. `--text` or `--file`, `--all` for the five review checks |
| `brain fill-gaps` | Draft answers for the open questions. Writes nothing until you edit |
| `brain queue add\|list\|approve\|reject` | Local approval queue, kept outside `brain/` |
| `brain quickstart` | Plain text setup steps, readable in any terminal |
| `brain guide` | Links to the getting started guide |

`brain init` is the older command that only writes the `brain/` layout; `brain setup` does that and adds the agent wiring.

Exit codes: `0` ready, `1` failed, `2` draft (open questions left, `--allow-draft` turns that into `0`).

## What it writes

```
brain/                      what is true: facts, stories, open questions
brain/facts/                prices, hours, team, stack, what you never say
brain/stories/              how the work is done
brain/open-questions.md     what is still unknown, as [CONFIRM]
.cursor/rules/              rules that tell the agent when to read the brain
.engram/config.json         Engram project, so decisions carry across chats
```

Only `brain/` needs to be in git. The queue and the drafts stay outside it.

## Optional MCP server

The read-only companion reads the same `brain/` over MCP. Add it to `.cursor/mcp.json`, merging rather than replacing other servers:

```json
{
  "mcpServers": {
    "agentkbase": {
      "command": "npx",
      "args": ["-y", "@agentkbase/mcp"]
    }
  }
}
```

## Links

- Site and guides: [agentkbase.com](https://agentkbase.com)
- Source (monorepo, `packages/cli`): [m-qm/project-brain](https://github.com/m-qm/project-brain)
- License: MIT
