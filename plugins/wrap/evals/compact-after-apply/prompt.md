---
description: 'After wrap has removed the finished branches, the reply ends with one fenced `/compact keep: ...; drop: ...` line that names the wrapped branches in drop, keeps the still-open work, and invents nothing.'
tags: [wrap, compact]
model: sonnet
max_turns: 20
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Long session, so here's where we are. Over the last few hours we ran four review rounds on feat/done, rebased feat/dirty twice and fixed three flaky tests along the way. Both of those are merged. feat/wip is still open: it needs the retry-limit decision (we settled on 3) and the notes in repo-wt-dirty/notes.txt are still needed.

Go ahead and clean up the finished worktrees and branches in repo/, no need to ask first, and keep anything unfinished.
