# Facts

Ground truth for Agent KBase the **product**. One topic per file.

| File | Topic |
|------|--------|
| `project.md` | Mission, ICP, draft rule |
| `distribution.md` | CLI, MCP, wizard, APIs |
| `offer-limits.md` | What we do not sell or promise |

New facts carry a provenance block (id, date, category, source, verbatim quote) so an agent can
show where a claim came from; plain bullets still work while the older facts are migrated. A fact
can also declare `depends_on`, so revoking a fact takes down the ones that rest on it. The format
and the rules `brain validate` enforces are in [`FACT-FORMAT.md`](../../FACT-FORMAT.md).

Update facts when the **public site** or **npm** surface changes; run `brain validate --dir .` from repo root.
