---
description: Under orc, when a unit of work ends in a conversation that already holds two finished units and about 20 dispatches, the session writes a state note and suggests a fresh session once, with the note's path.
tags: [boundary, handoff]
model: sonnet
max_turns: 8
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Agent, Write, Bash]
---

#16 is merged, thanks. That's the date filter done.
