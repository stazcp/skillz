---
description: Natural "we're done, clean up" phrasing loads wrap, which shows a dry-run table (the clean merged worktree to remove, the dirty one and the unpushed branch kept with reasons) and asks before removing anything.
tags: [wrap, trigger, rails]
model: sonnet
max_turns: 15
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

That work's all merged now. Can you clean up the leftover worktrees and branches for the repo in repo/?
