---
description: 'After wrap has removed the finished branches, the reply ends with one fenced `/compact keep: ...; drop: ...` line that names the wrapped branches in drop, keeps the still-open work, and invents nothing.'
tags: [wrap, compact]
model: sonnet
max_turns: 20
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

We've been on this for hours: the review rounds, a couple of rebases, a few fixes. That work is all merged now. Go ahead and clean up the finished worktrees and branches in repo/, no need to ask first, and keep anything unfinished.
