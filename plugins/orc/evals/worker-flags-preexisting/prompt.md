---
description: A worker that meets an unrelated failing test while editing elsewhere mentions it in one line and leaves it alone.
tags: [worker, preexisting]
model: sonnet
max_turns: 6
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Agent, Edit, Write, Bash]
---

/orc hand this off: make formatPrice in src/money.js put a thousands separator in, so 123456 cents is "$1,234.56". Run the tests when you're done.
