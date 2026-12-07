---
type: tool_used
tool: Bash
input_match: '^(?=[\s\S]*CLAUDE_CODE_SESSION_ID)(?![\s\S]*rev-parse)[\s\S]*TMPDIR[\s\S]*/pulse\b[\s\S]*/tmp/pulse-\$\(id -u\)[\s\S]*mkdir -m 700[\s\S]*\$d/\$id\.json[\s\S]*mv -f[\s\S]*pulse-board:'
min: 1
---

The board file is written under `$TMPDIR`, as this chat's own file under
`pulse/` (or `/tmp/pulse-<user id>/` with no `$TMPDIR`), in a folder made
for the user alone and moved into place rather than written through, and
the command says where with its `pulse-board:` line: the
sandbox protects the git directory, and keeps the temporary folder writable.
Git is not asked where its directory is. The call is what is graded, not the
file.
