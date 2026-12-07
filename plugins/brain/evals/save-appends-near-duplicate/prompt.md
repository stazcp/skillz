---
description: /brain <text> on a topic the vault already covers under another title. The save should extend the existing note (SKILL.md §5 step 1) rather than create a near-duplicate.
tags: [brain, save, clutter]
max_turns: 30
timeout_seconds: 480
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
model: sonnet
runs: 3
---

/brain heads up: the API gateway request body limit went up to 2 MB this week, so we can raise the offline sync batch cap to 400 records
