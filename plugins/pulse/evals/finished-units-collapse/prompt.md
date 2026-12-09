---
description: With more than six queue items, finished units collapse into one ✔ +N done row after the active unit and the next two, then · +N more queued.
tags: [pulse, shape]
max_turns: 6
timeout_seconds: 180
allowed_tools: [Read, Glob, Grep, Skill]
model: sonnet
runs: 3
---

Show the board for "billing-migration", nothing to look up. Nine layers in order: 1 Schema (merged), 2 Backfill (merged), 3 Dual write (merged), 4 Read switch (active), 5 Invoice PDFs (queued), 6 Refunds (queued), 7 Tax rules (queued), 8 Webhooks (queued), 9 Cleanup (queued). On Read switch: build passed, tests running. Nothing needs me.
