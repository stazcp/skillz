---
description: A handed-off investigation comes back with its claims labelled measured, inferred or guess.
tags: [worker, evidence]
model: sonnet
max_turns: 6
timeout_seconds: 240
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

/orc hand this off: request() in src/client.js uses 4 retries, but src/defaults.js says 2. Why?
