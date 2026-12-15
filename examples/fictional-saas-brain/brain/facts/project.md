# Project facts — Taskflow Lite

A fictional example brain for the Agent KBase OSS repository. Billing is not implemented in v1.

## Mission

Help small internal teams track work in one lightweight web app.

## Ground truth

Five facts in the provenance format (FACT-FORMAT.md): one bullet an agent may repeat, plus
the id, date, category, source and a verbatim quote that supports it.

- Taskflow Lite is a fictional SaaS for small teams to track tasks and weekly goals.

  id: F-0001
  date: 2026-12-15
  category: identity
  confidence: confirmed
  status: active
  source: brain/AGENTS.md
  quote: "a fictional SaaS for small teams to track tasks and weekly goals"

- Taskflow Lite runs on Next.js and Postgres, with no mobile app in v1.

  id: F-0002
  date: 2026-12-15
  category: product
  confidence: confirmed
  status: active
  source: brain/AGENTS.md
  quote: "Stack is Next.js and Postgres; no mobile app in v1."

- Auth is email magic link only until SSO is decided.

  id: F-0003
  date: 2026-12-15
  category: policy
  confidence: confirmed
  status: active
  source: brain/AGENTS.md
  quote: "Auth is email magic link only until SSO is decided."

- Billing is not implemented in v1, so no plan or price can be quoted.

  id: F-0004
  date: 2026-12-15
  category: pricing
  confidence: confirmed
  status: active
  source: brain/facts/project.md
  quote: "Billing is not implemented in v1."

- Agents must not invent user counts or revenue.

  id: F-0005
  date: 2026-12-15
  category: policy
  confidence: confirmed
  status: active
  source: brain/AGENTS.md
  quote: "Do not invent user counts or revenue."

## Do not invent

Anything not listed above must be confirmed with the project owner before you state it as fact.
