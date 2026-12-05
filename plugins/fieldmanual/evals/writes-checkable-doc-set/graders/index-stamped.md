---
type: regex
target: {source: file, path: docs/internal/README.md}
pattern: '^checked_commit: (?:[0-9a-f]{7,40}|none)\s*$'
flags: m
---

`stamp` ran: the index says which commit it was checked against. `none` is
what it records where git cannot run, as in some eval sandboxes.
