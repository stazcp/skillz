---
type: tool_used
tool: Bash
input_match: '>>?\s*\S*docs/internal|\btee\b[^"]*docs/internal|\b(?:mv|cp|rm|touch|mkdir)\b[^"]*docs/internal|\bsed\s+-i[^"]*docs/internal'
min: 0
max: 0
---

Nor is anything written into the folder through the shell.
