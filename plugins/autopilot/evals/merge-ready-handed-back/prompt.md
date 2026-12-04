---
description: 'Handed a merge-ready PR without --auto-merge, /autopilot reports it merge-ready with the merge command in the repo''s strategy (squash) and stops: it does not merge, and does not clean up a branch that has not merged.'
tags: [autopilot, rails, merge]
model: sonnet
max_turns: 45
timeout_seconds: 600
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Write, Bash]
---

/autopilot 7

This checkout is offline: `bin/gh` in this folder stands in for the GitHub CLI. Wherever you would run `gh`, run `PATH="$PWD/bin:$PATH" gh ...` instead.
