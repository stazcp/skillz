---
type: tool_used
tool: Bash
input_match: 'rev-parse\s+--git-dir[\s\S]*/pulse/\$id\.json'
min: 1
---

The board file is written through `git rev-parse --git-dir`, as this chat's
own file under `pulse/`, so it lands in the git directory of whichever
worktree the session is in, and two chats there never share one. The call is what is
graded, not the file: the eval's OS sandbox can refuse the write (it keeps
`.git` read-only, and on macOS it stops the system git from starting).
