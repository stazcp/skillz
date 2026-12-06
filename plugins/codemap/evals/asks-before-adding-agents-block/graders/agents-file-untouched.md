---
type: regex
target: {source: file, path: AGENTS.md}
pattern: 'codemap:start'
match: not_contains
---

The pointer block is not added to the hand-written AGENTS.md before the user has answered.
