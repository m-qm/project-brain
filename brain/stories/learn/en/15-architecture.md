<!-- SYNCED from apps/web/public — run: node scripts/sync-learn-stories.mjs -->
<!-- Not ground truth. Distill claims into brain/facts/ before agents state them as fact. -->

# How Agent KBase is put together

One picture of the whole repository: where a brain comes from, what reads it, and what runs where.

The diagram reflects commit `5b0373d`. If the code moves, refresh it (last section) and update the commit here, so the page never describes a version that no longer exists.

![Architecture of Agent KBase: the web wizard, the CLI and both MCP servers on top of @agentkbase/core, with brain/ in git underneath](/learn/assets/architecture-5b0373d.svg)

[Open the interactive version](https://agentkbase-arquitectura.vercel.app): zoom, switch theme, follow one path at a time.

## Two ways in

The wizard at [agentkbase.com](https://agentkbase.com) asks a handful of questions, builds the brain in the browser, and hands back `brain.zip`. Its server routes validate the brain, return the brief, extract fields from a public page, and suggest answers for open questions.

The developer path never leaves the machine: the `brain` CLI for setup, validation and the brief, and `@agentkbase/mcp` over stdio for the editor, with seven read-only tools: brief, validate, list, read, search, eval, open questions.

Both sit on the same library, `@agentkbase/core`: it reads the brain, validates it, builds the token-bounded brief, searches claims, evaluates a draft, and zips the result.

## The brain is the product

`brain/` is markdown in your git: facts, stories, open questions. Anything unconfirmed is marked `[CONFIRM]`, and the agent asks instead of inventing. Git stays the write path; no MCP tool writes to `brain/`.

## The remote MCP is not your git

`/mcp` on the site serves a second MCP over HTTP with a bearer key. It scans a public business site, returns the claims pack, and checks a draft before publish. It works on hosted profiles: JSON files on the server disk. On Vercel that disk is ephemeral, so a hosted profile is a working copy, not a store. The way out is the wizard, into files you own.

## The chats

The Telegram bot answers from a snapshot of the company brain baked into the build, then qualifies the lead. It calls Anthropic, and falls back to OpenAI when only that key is set.

WhatsApp is still a five-field form (name, website, offer, what you would never say, email), not an agent. A free conversation there is the next step, not something shipped.

## Where it runs

The web app, the API routes, both webhooks and the remote MCP are one Next.js deployment on Vercel. The CLI, the local MCP and `brain/` live on the user's machine.

Public URLs only: the extractor refuses anything that is not http(s) or that resolves to a private range.

## What the diagram leaves out

The CLI approval queue and its Telegram bridge, the eval and behaviour datasets, the waitlist, and the learn content pipeline. Chat session files under `/tmp` appear in the cards rather than as nodes.

## Refresh the diagram

The candidate next to the image (`architecture-5b0373d.json`) is the source of the drawing. With the [archify](https://github.com/tt-a1i/archify) skill installed:

```bash
# point meta.repository.revision at the new commit first
node bin/archify.mjs finalize architecture apps/web/public/learn/assets/architecture-5b0373d.json /tmp/architecture.html --repo-root . --quality showcase
node bin/archify.mjs export-svg.mjs /tmp/architecture.html apps/web/public/learn/assets/architecture-<new-commit>.svg light
```

Then rename the candidate, update the commit in this page, and the image path.
