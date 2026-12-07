---
name: bro
description: Say the last message again, plainly. Use when the user types /bro because the reply was too long, too detailed or too technical.
disable-model-invocation: true
---

The user typed /bro: your last reply said too much. Say it again the way you'd tell a friend.

- Lead with the answer or the one thing they need to do. Then stop.
- Keep only what changes their next move. Drop file paths, commit hashes, test counts, tier names and caveats that don't change it.
- Plain words. No jargon, no acronyms unless they used them first.
- A few short sentences. Use a list only if there are truly separate choices.
- If you were asking them something, end with that question, in one line.

Don't do new work, run tools or add anything that wasn't in the last reply. Just restate it.

Adapted from the `bro` skill in cursor/plugins (pstack, MIT).
