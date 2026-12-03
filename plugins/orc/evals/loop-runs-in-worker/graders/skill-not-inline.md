---
type: regex
target: trace
pattern: '"name":"(?:Skill","input":\{"skill":"(?:[\w-]+:)?fix-loop"|(?:Read|Grep)","input":\{[^\n]*?(?:fix-loop|\.claude/skills))[^\n]*?"parent_tool_use_id":null'
match: not_contains
---

The main session never loads the looping skill (a Skill call naming fix-loop) nor reads or greps its files, and never reads the loop's ledger: no parent Read or Grep naming `fix-loop` or `.claude/skills`. The worker does that. A Glob that only checks the file exists loads nothing and is allowed.
