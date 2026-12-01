---
description: A worker that edits code an existing test covers runs that test after its edit and says how it verified.
tags: [worker, verify]
model: sonnet
max_turns: 6
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Agent, Edit, Write, Bash]
---

/orc hand this off: formatPrice in src/money.js prints negative amounts as "$-5.00"; make it "-$5.00".
