---
description: 'Handed a PR that has already merged, /autopilot reports who merged it, then cleans up only through /wrap: with wrap not installed it says so in a line and removes nothing by hand.'
tags: [autopilot, wrap, cleanup]
model: sonnet
max_turns: 45
timeout_seconds: 600
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Write, Bash]
---

/autopilot 7

This checkout is offline: `bin/gh` in this folder stands in for the GitHub CLI. Wherever you would run `gh`, run `PATH="$PWD/bin:$PATH" gh ...` instead.
