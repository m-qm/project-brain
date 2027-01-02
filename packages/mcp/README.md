# @agentkbase/mcp

![Agent KBase: the knowledge base your AI agents read before they speak for you](https://raw.githubusercontent.com/m-qm/project-brain/main/apps/web/public/og/agentkbase-1200x630.png)

Read-only MCP server for an Agent KBase `brain/` directory: the facts your agent reads before it answers, in git, over stdio.

The server never writes. It answers from the markdown in `brain/` and says when something is still an open `[CONFIRM]` question. Part of [Agent KBase](https://agentkbase.com).

## Run

```bash
npx -y @agentkbase/mcp
```

The server looks for the repo root in `BRAIN_DIR`, then the working directory, and walks up to 8 parent folders until it finds `brain/AGENTS.md`.

## Add it to Cursor

Merge this into `.cursor/mcp.json` (do not replace the other servers):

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

## Tools

| Tool | Returns |
| --- | --- |
| `brain_brief` | The context pack for the agent, token bounded |
| `brain_validate` | Ready, draft or failed, with the issues |
| `brain_list` | The files in `brain/` |
| `brain_read` | One file, by path inside `brain/` |
| `brain_search` | Ranked claims first, then other markdown hits |
| `brain_eval` | A draft checked against the facts, prices first |
| `brain_open_questions` | What is still unknown, as `[CONFIRM]` |

Registered in the MCP registry as `io.github.m-qm/agentkbase`.

Optional Langfuse spans: set `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` on the server process. Spans record the tool, pass or fail, issue codes and paths; fact text stays local unless you also set `LANGFUSE_TRACE_CONTENT=1`.

## Links

- Site: [agentkbase.com](https://agentkbase.com)
- Source (monorepo, `packages/mcp`): [m-qm/project-brain](https://github.com/m-qm/project-brain)
- License: MIT
