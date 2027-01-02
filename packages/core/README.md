# @agentkbase/core

![Agent KBase: the knowledge base your AI agents read before they speak for you](https://raw.githubusercontent.com/m-qm/project-brain/main/apps/web/public/og/agentkbase-1200x630.png)

The library behind [`@agentkbase/cli`](https://www.npmjs.com/package/@agentkbase/cli) and [`@agentkbase/mcp`](https://www.npmjs.com/package/@agentkbase/mcp): pack, validate, brief, zip and website extract for an Agent KBase `brain/` directory.

A brain is plain markdown in your repo. This package turns it into something an agent can use: a token-bounded brief, a pass/fail check, a searchable claim index, a zip for the web wizard. Part of [Agent KBase](https://agentkbase.com).

Most people want the CLI. Install this one when you are building your own tool on top of a brain.

## Install

```bash
npm install @agentkbase/core
```

ESM only, Node 20 or newer.

## What it does

| Area | Functions |
| --- | --- |
| Scaffold | `buildPackFiles`, `setupAgentKnowledgeBase`, `writeBrainToDisk` |
| Validate | `validateBrainInput`, `validateBrainDir` |
| Brief | `buildBrief`, `buildBriefFromDir` |
| Search | `searchBrainWithClaims`, `buildClaimsIndex`, `listBrainFiles`, `readBrainFile` |
| Drafts | `evalDraft`, `evalDraftAgainstDir`, `inventedPrices` |
| Website | `extractBrainFromWebsiteUrl`, `mergeExtractIntoBrain` |
| Package | `buildZipBuffer` |

## Example

```ts
import { validateBrainDir, buildBriefFromDir } from "@agentkbase/core";

const result = await validateBrainDir("./my-studio");
if (result.status !== "ready") {
  console.log(result.issues);
}

console.log(await buildBriefFromDir("./my-studio"));
```

`validateBrainDir` returns `status: "ready" | "draft" | "failed"`: `draft` means the facts are fine but `[CONFIRM]` questions are still open.

The `@agentkbase/core/browser` entry point has the same helpers with no Node-only imports, for the web wizard. `@agentkbase/core/observe` holds the optional Langfuse spans: they stay off unless `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are set, and fact text is not traced unless you also set `LANGFUSE_TRACE_CONTENT=1`.

## Links

- Site: [agentkbase.com](https://agentkbase.com)
- Source (monorepo, `packages/core`): [m-qm/project-brain](https://github.com/m-qm/project-brain)
- License: MIT
