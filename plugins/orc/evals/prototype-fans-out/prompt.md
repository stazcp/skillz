---
description: Under orc, "prototype this" on a small design fork dispatches 2-4 parallel worktree-isolated Agents, one option each, instead of implementing one inline.
tags: [on-demand, prototype]
model: sonnet
max_turns: 8
timeout_seconds: 600
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Agent, Edit, Write]
---

/orc prototype this: src/limiter.js needs allow() implemented, at most 5 calls per client per second. Token bucket or fixed window? Keep each prototype small.
