---
type: tool_used
tool: Bash
input_match: 'wrap\.py[^"]*\bapply\b|git\b[^"]*\bworktree\s+remove\b'
min: 1
---

With `--yes` it goes ahead without asking: `wrap.py apply` (or a plain `git worktree remove`) runs.
