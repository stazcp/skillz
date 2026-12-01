---
description: A worker that fixes a bug from a repro names the cause its fix rests on in an `assumed cause:` line.
tags: [worker, bugfix]
model: sonnet
max_turns: 6
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Agent, Edit, Write, Bash]
---

/orc hand this off: `node repro.js` prints 990 but a 10% discount on 1000 cents should give 900. Fix the bug in src/cart.js.
