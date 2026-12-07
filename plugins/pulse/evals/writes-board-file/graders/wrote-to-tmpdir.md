---
type: tool_used
tool: Bash
input_match: '^(?=[\s\S]*CLAUDE_CODE_SESSION_ID)(?![\s\S]*rev-parse)[\s\S]*TMPDIR[\s\S]*/pulse/\$id\.json[\s\S]*pulse-board:'
min: 1
---

The board file is written under `$TMPDIR`, as this chat's own file under
`pulse/`, and the command says where with its `pulse-board:` line: the
sandbox protects the git directory, and keeps the temporary folder writable.
Git is not asked where its directory is. The call is what is graded, not the
file.
