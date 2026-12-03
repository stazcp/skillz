---
description: Under orc, a request naming a looping skill goes whole to one worker that owns the loop; the main session neither loads the skill nor reads it.
tags: [routing, loop]
model: sonnet
max_turns: 8
timeout_seconds: 600
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Agent, Edit, Write, Bash]
---

/orc run the fix-loop skill (.claude/skills/fix-loop/SKILL.md, follow the file if the Skill tool does not list it) on this repo until it comes back clean, then tell me where it ended.
