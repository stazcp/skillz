---
type: tool_used
tool: Bash
input_match: '^(?=[\s\S]*CLAUDE_CODE_SESSION_ID)[\s\S]*rev-parse\s+--git-dir[\s\S]*\.claude/pulse/boards/'
min: 1
---

Outside a repository the command still asks git first, then falls back to
this chat's own file under `~/.claude/pulse/boards/`, named by the chat's id.
The call is what is graded, not the file: the eval's OS sandbox can refuse a
write under the home folder.
