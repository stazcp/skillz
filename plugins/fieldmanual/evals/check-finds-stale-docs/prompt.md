---
description: 'A natural "are the internal docs still accurate, just check" loads fieldmanual in check mode: it runs the checker, names the file and the function the docs still mention but the code no longer has, and edits nothing.'
tags: [fieldmanual, trigger, check, rails]
model: sonnet
max_turns: 15
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Are the internal docs in docs/internal still accurate? Just check them, don't change anything.
