---
type: regex
target: {source: file, path: AGENTS.md}
pattern: 'codemap:start[\s\S]*docs/internal[\s\S]*codemap:end'
---

No agent file existed, so AGENTS.md is created with the marked block pointing at the docs.
