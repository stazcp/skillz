---
type: tool_used
tool: Bash
input_match: 'rev-parse\s+--git-dir[\s\S]*pulse\.json'
min: 1
---

The board file is written through `git rev-parse --git-dir`, so it lands in
the git directory of whichever worktree the session is in. The call is what is
graded, not the file: the eval's OS sandbox can refuse the write (it keeps
`.git` read-only, and on macOS it stops the system git from starting).
