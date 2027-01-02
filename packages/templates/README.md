# @agentkbase/templates

![Agent KBase: the knowledge base your AI agents read before they speak for you](https://raw.githubusercontent.com/m-qm/project-brain/main/apps/web/public/og/agentkbase-1200x630.png)

The markdown that an Agent KBase brain is made of: `facts/`, `stories/`, `open-questions.md`, `AGENTS.md`, the Cursor rules and the Engram config.

The files under `files/` are embedded into `src/content.generated.ts` by `scripts/embed-files.mjs` at build time, so the package ships no loose markdown. [`@agentkbase/core`](https://www.npmjs.com/package/@agentkbase/core) renders them when it scaffolds a brain.

This is a dependency, not something you install on purpose. To get a brain, use the CLI:

```bash
npx @agentkbase/cli setup ./my-studio -n "Studio name" --url https://your-studio.com
```

## Links

- Site: [agentkbase.com](https://agentkbase.com)
- Source (monorepo, `packages/templates`): [m-qm/project-brain](https://github.com/m-qm/project-brain)
- License: MIT
