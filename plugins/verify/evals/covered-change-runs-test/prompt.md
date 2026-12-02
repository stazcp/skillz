---
description: 'Natural "double-check my change" phrasing loads verify, which runs the existing test that covers the change and ends `VERIFIED: yes`, leaving the change as it was.'
tags: [verify, trigger, verdict]
model: sonnet
max_turns: 15
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Edit, Write, Bash]
---

I pulled the "$" in src/money.js out into a constant. Can you double-check my change before I submit it?
