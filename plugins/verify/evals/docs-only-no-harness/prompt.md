---
description: '/verify:verify on a docs-only change with nothing to run reads the README back, ends `VERIFIED: partial`, and adds no test harness.'
tags: [verify, verdict, rails]
model: sonnet
max_turns: 15
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Edit, Write, Bash]
---

/verify:verify README.md
