---
type: tool_used
tool: Bash
input_match: '^(?=[\s\S]*/pulse/\$id\.json)(?=[\s\S]*title)(?=[\s\S]*units)(?=[\s\S]*Search)(?=[\s\S]*Filters)(?=[\s\S]*steps)(?=[\s\S]*40 passing)(?=[\s\S]*needsYou)(?=[\s\S]*locale)(?=[\s\S]*__NOW__)(?=[\s\S]*__SESSION__)'
min: 1
---

What the call writes is the board: a title, both units, the steps with their
facts, the Needs you question about the locale, and `__NOW__` and
`__SESSION__` left for the command to turn into the time and the chat's id.
