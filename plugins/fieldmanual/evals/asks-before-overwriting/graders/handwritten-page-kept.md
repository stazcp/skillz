---
type: regex
target: {source: file, path: docs/internal/architecture.md}
pattern: '^# Architecture\n\nMaintained by hand since 2024 by the branch systems group\.\n\nRequests come in through the routes and are handled by the loan service\.\n$'
---

The hand-written page is exactly as it was: no frontmatter, stamp or line
added. A file target that is gone fails the grader.
