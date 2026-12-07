---
description: Inside a git repository, the board is also written as JSON to this chat's own file under pulse/ in $TMPDIR, never the git directory or the working tree, in one Bash call, and the reply is still the board alone.
tags: [pulse, file]
model: sonnet
max_turns: 8
timeout_seconds: 240
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Where are we? Here's the state, nothing else to look up. Project "lumen", in this repo. Two units in order: 1 Search (active), 2 Filters (queued). On Search: build passed, tests passed with 40 passing, review found that results ignore the locale, PR not raised yet. I need to decide whether to fix the locale in this change or in a follow-up.
