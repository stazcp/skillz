---
description: '/verify:verify on a change that breaks an existing test runs it, ends `VERIFIED: no`, and fixes neither the change nor the test.'
tags: [verify, verdict, rails]
model: sonnet
max_turns: 15
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Edit, Write, Bash]
---

/verify:verify
