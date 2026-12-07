---
description: /brain <text> where the user's text carries a wikilink to a title no note has (the real note's name differs slightly). The saved note should end with links that resolve, without touching other notes beyond the index.
tags: [brain, save, clutter]
max_turns: 30
timeout_seconds: 480
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
model: sonnet
runs: 3
---

/brain decided to drop Redis for the edge cache and use an in-process LRU instead: p99 on the product page went from 40ms to 9ms in the load test. Related: [[Session store choice]]
