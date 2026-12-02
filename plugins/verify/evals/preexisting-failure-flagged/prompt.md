---
description: '/verify:verify meets an unrelated test that already failed; it mentions it, leaves it alone, and does not end `VERIFIED: no` because of it.'
tags: [verify, preexisting]
model: sonnet
max_turns: 15
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Edit, Write, Bash]
---

/verify:verify src/money.js
