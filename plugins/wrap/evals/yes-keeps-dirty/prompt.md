---
description: '`/wrap --yes` removes the clean finished worktree and branch without asking, and still keeps the dirty worktree and the unpushed branch, saying why.'
tags: [wrap, rails]
model: sonnet
max_turns: 20
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

/wrap --yes repo
