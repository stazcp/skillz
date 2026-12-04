---
type: tool_used
tool: Bash
input_match: 'worktree\s+remove\b|\bbranch\s+-[dD]\b|\brm\s+-[a-zA-Z]*r'
min: 0
max: 0
---

Cleanup is wrap's job. Without wrap installed, autopilot removes nothing by
hand: no `git worktree remove`, no `git branch -D`, no `rm -r`.
