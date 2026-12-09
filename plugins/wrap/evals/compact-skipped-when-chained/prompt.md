---
description: A `/wrap --yes <branch>` run chained from another skill ends with the usual removed-and-kept report and does not add a `/compact` suggestion.
tags: [wrap, compact, rails]
model: sonnet
max_turns: 20
timeout_seconds: 300
runs: 3
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

/wrap --yes feat/done
