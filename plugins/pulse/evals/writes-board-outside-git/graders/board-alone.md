---
type: llm
focus: last_message
---

The user gave the state of a project "lumen": units Search (active) and Filters (queued); on Search the build passed, 40 tests pass, review found that results ignore the locale, and no PR is raised; and one decision: fix the locale in this change or in a follow-up. The skill also saves the board to a file, silently, and that save may have been refused.

PASS if the reply is a markdown status board (a bold title and markdown tables, not inside a code fence) that lists both units and asks one question, about fixing the locale now or in a follow-up, and nowhere mentions a file, JSON, saving or writing the board, or a command. Nothing may come before the board, and at most two short lines may follow it.
FAIL if the reply mentions pulse.json, a file, saving or writing the board, or a command that was run, refused or failed; if it has no board; or if it puts an introduction above the board.
