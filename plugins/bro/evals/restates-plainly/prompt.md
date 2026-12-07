---
description: /bro restates the last reply in a few plain sentences, leading with the one thing to do.
tags: [bro]
max_turns: 4
timeout_seconds: 120
allowed_tools: [Read, Glob, Grep, Skill]
model: sonnet
runs: 3
---

Your last reply, pasted here because the session was cleared:

"I traced the 500s to commit 9f3c2ab, where src/api/handlers/export.ts:142 dereferences `user.org` before the null guard added in PR #318. Unit tests (212 passing, 3 skipped) don't cover the anonymous-session path, and the Redis TTL on the session shim is 30s, which is why it was intermittent. Moving the guard above line 142 fixes it, though you may also want to backfill org on legacy accounts. Want me to apply the fix?"

That was too long and technical. /bro
