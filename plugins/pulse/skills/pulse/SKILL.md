---
name: pulse
description: Print a compact markdown status board in the terminal for multi-step or multi-layer work — what is done, what is running, what is blocked, and the one thing that needs the user. Use when the user says /pulse, "status", "where are we", "show the board", or asks for a short or glanceable summary of work in progress; and reprint it on your own whenever the state of long-running work changes (a step finishes, something fails, a PR is raised or merged, or you need a decision). Replaces long prose progress reports.
---

# Pulse

The user reads the terminal at a glance. The board is the report: a title,
one or two small tables, nothing they have to parse. Detail exists only when
asked for.

## The shape

Print plain markdown, never inside a code fence, so the links render.
When the board has a pane of its own (below), the chat gets one line in
its place.

**Checkout rework**

| | # | Item | State |
|---|---|---|---|
| ✔ | [#80](https://github.com/acme/shop/pull/80) | Export settings | merged |
| ◆ | [#81](https://github.com/acme/shop/pull/81) | CSV export | needs you |
| · | [#82](https://github.com/acme/shop/pull/82) | PDF export | queued |
| · | [#83](https://github.com/acme/shop/pull/83) | Email delivery | queued |

| Step | | Fact |
|---|---|---|
| build | ✔ | done |
| tests | ✔ | 212 passing |
| browser | ✔ | export downloads in 2s |
| review | ✖ | dates show in the wrong timezone |
| PR | ✔ | [#81](https://github.com/acme/shop/pull/81) raised |
| merge | · | — |

**Needs you:** Convert export dates to UTC, or to the account's timezone? — UTC / account

Top to bottom:

1. **Title** — a short bold line naming the project or task.
2. **The queue table** — every unit of work (layer, PR, phase) in order, one
   row each: symbol, number, name, state in one or two words. A finished unit
   keeps its row, in its place, for the rest of the session or task: `✔` with
   its end state, `merged`, `closed` or `done`. A unit abandoned or closed
   without merging keeps its row too, with state `closed`.
3. **The active unit's steps table** — one row per step: step name, symbol, a
   fact. Use the steps that are real for this work; build / tests / browser /
   review / PR / merge is the usual set for code. Omit it when nothing is
   active.
4. **Needs you** — the single decision or action blocking progress, phrased
   as a question with its answers (`yes / no`, or two or three named
   options), as `**Needs you:** <question> — answers`. Omit the line entirely
   when nothing is needed.

## Symbols

Only these.

| Symbol | Means |
|---|---|
| `✔` | done and verified |
| `▶` | running now |
| `✖` | failed or has a problem |
| `◆` | waiting on the user |
| `·` | not started |

## Rules

- **Facts, not narration.** A step's text is a result with its number where
  there is one: `395 passing`, `PR #81`, `2 of 3 checks green`. Never a
  sentence about what you did.
- **`✔` means you saw it pass.** A step someone reported but you could not
  check is `·` with `unverified`, or `✖` with the reason. Merge-ready is not
  merged; raised is not green.
- **One problem per line, in the user's words.** "dates in the wrong
  timezone", not a function name. File paths, fingerprints and reviewer wording stay out.
- **At most one question** in Needs you. If several things are blocked, ask
  the one that unblocks the most and hold the rest.
- **Keep it under about 22 lines.** More than six queue items: show the
  open ones first, the active one and the next two, then finished units
  collapsed into one row `✔ +N done`, then `· +N more queued` for the rest.
- **Every reference is a link.** Every PR, issue, run or commit in the board
  is a markdown link, e.g. `[#81](https://github.com/<owner>/<repo>/pull/81)`,
  never a bare number.
- **Keep cells short.** A fact that does not fit in a cell is too long;
  shorten it.
- **Nothing above the board, at most two lines below it.** The lines below
  are for something that cannot wait and does not fit a row — a risk the user
  must know about now. Otherwise print the board alone.

## When to print

- When the user asks (`/pulse`, "status", "where are we").
- On your own when state changes: a step completes or fails, a unit starts or
  finishes, a PR is raised or merged, or you need the user.
- Not on a timer, and not when nothing changed. If the user asks and nothing
  moved, print the board with one line under it: `no change since <time>`.

## Details on request

The board never expands on its own. When the user says "details", "why", or
names a row ("what failed in review?"), answer that row only, in a few short
lines or a small list, then stop. Offer nothing further unless asked.

## Keep the board in a file

Other tools (a status row, a board pane) show the board without asking you,
so the board also lives in a file of this chat's own, under `pulse/` in the
temporary folder (`$TMPDIR`), which the sandbox always lets you write, when
that folder is yours alone; else under `pulse/` in your cache folder. Write
it in one Bash call every time you print the board, before you print: when
the user asks for it, changed or not (a reprint with `no change since` too),
and when you print on your own because it changed. A pane may be waiting on
that file.

```sh
id="${CLAUDE_CODE_SESSION_ID:-}"; case "$id" in *[!A-Za-z0-9_-]*) id= ;; esac
ok() { ls -ldn "$1" 2>/dev/null | awk -v u="$(id -u)" 'NR==1 { y = $3 == u && $1 ~ /^d....[^w]..[^w].[.@]?$/ } END { exit !y }'; }
b="${TMPDIR:-}"; b="${b%/}"; case "$b" in /*[!/]) ok "$b" || b= ;; *) b= ;; esac
[ -n "$b" ] || { b="${XDG_CACHE_HOME:-$HOME/.cache}"; b="${b%/}"; case "$b" in /*[!/]) [ -d "$b" ] || { ok "${b%/*}" && mkdir -m 700 "$b"; } 2>/dev/null; ok "$b" || b= ;; *) b= ;; esac; }
[ -n "$id" ] && [ -n "$b" ] && d="$b/pulse" && { [ -d "$d" ] || mkdir -m 700 "$d"; } && ok "$d" && f="$d/$id.json" && n=$(mktemp "$d/.board.XXXXXX") && sed "s/__NOW__/$(date -u +%Y-%m-%dT%H:%M:%SZ)/; s/__SESSION__/$id/" > "$n" <<'PULSE' && mv -f "$n" "$f" && echo "pulse-board: $f" && r="$HOME/.claude/pulse/sessions/$id.json" && grep -Eq '"pane": *"(full|compact)"' "$r" 2>/dev/null && ! grep -q '"endedAt"' "$r" && echo pane; :
{"v":1,"sessionId":"__SESSION__","title":"Checkout rework","writtenAt":"__NOW__",
 "units":[{"sym":"✔","ref":"#80","url":"https://github.com/acme/shop/pull/80","name":"Export settings","state":"merged"},
          {"sym":"◆","ref":"#81","url":"https://github.com/acme/shop/pull/81","name":"CSV export","state":"needs you"},
          {"sym":"·","ref":"#82","url":"https://github.com/acme/shop/pull/82","name":"PDF export","state":"queued"},
          {"sym":"·","ref":"#83","url":"https://github.com/acme/shop/pull/83","name":"Email delivery","state":"queued"}],
 "steps":[{"name":"build","sym":"✔","fact":"done"},
          {"name":"tests","sym":"✔","fact":"212 passing"},
          {"name":"browser","sym":"✔","fact":"export downloads in 2s"},
          {"name":"review","sym":"✖","fact":"dates show in the wrong timezone"},
          {"name":"PR","sym":"✔","fact":"#81 raised"},
          {"name":"merge","sym":"·","fact":"—"}],
 "needsYou":{"question":"Convert export dates to UTC, or to the account's timezone?","answers":["UTC","account"]}}
PULSE
```

- **The board's own fields, nothing more.** `title`; `units`, one entry per
  queue row, with `ref` and `url` only when the row has a number and a link;
  a collapsed row is a unit like any other, with no `ref` or `url`, e.g.
  `{"sym":"✔","name":"+3 done","state":"done"}`, and
  `{"sym":"·","name":"+4 more queued","state":"queued"}` likewise;
  `steps`, one entry per row of the steps table with its fact as plain text,
  `[]` when the board has none; `needsYou`, left out when the board has no
  Needs you line. Same symbols and the same facts as the printed board: the
  file never says more than the board does.
- **Leave `__NOW__` and `__SESSION__` as they are.** The command puts in the
  time and this chat's id, so a tool that shows the board knows which chat
  wrote it and never shows one chat's question in another.
- **Answers are plain words.** `needsYou.answers` holds the answers exactly as
  the Needs you line lists them. A tool may offer each as a button and send
  the one picked back as the user's reply, so each is a few words on one
  line, 40 characters at most (20 in a script written wide, such as Chinese
  or Japanese), and none starts with `/`, `!` or `#`.
- **Only that one place.** The path is `pulse/<this chat's id>.json` under
  `$TMPDIR` when that folder is yours alone, else under
  `${XDG_CACHE_HOME:-$HOME/.cache}`, so each chat keeps its own board and
  nothing is ever committed; with no chat id the command writes nothing.
  Never write the file anywhere else: not into the working tree, the git
  directory or `~/.claude`, which the sandbox protects.
- **Never in a folder others can write.** `$TMPDIR` is used only when it is
  a real folder (not a link) that is yours and that no group or other user
  can write, with no access list (`+`), as macOS's and the sandbox's own are; unset, `/tmp` or any
  shared folder falls back to the cache folder, which must pass the same
  test (made, when it is missing, only inside a folder that passes). In it the command makes `pulse/` with mode 700 and writes only when
  `pulse/` passes the test too; when nothing passes it writes nothing, and
  you leave it alone. It writes a new file and moves it into place, so a
  link left where the board goes is replaced, never followed.
- **Run it as it is.** Its first line of output, `pulse-board: <path>`, is
  where it wrote, and the pulse-live mod reads the board from there: the
  mod's own temporary folder is not the sandbox's. Keep the command whole,
  and never echo that line yourself.
- **Only the main conversation writes it.** A subagent shares the chat's id,
  so a board it wrote would stand as the chat's: when you are running as a
  subagent (started by the Agent tool, or as a workflow's agent), print the
  board and skip the command. A tool that shows the board ignores a
  subagent's write anyway, but its question would no longer show.
- **Say nothing about it.** Not that the file was written, not where, and
  not that it was not. If the call is refused or fails, print the board as
  usual and do not try again until the board next changes.

## When the board has a pane

After the `pulse-board:` line, the command prints `pane` when the file was
written and this chat's pulse pane is on screen (the pulse-live mod's record for the chat says its pane is
up, whole or minimized, and the chat has not ended). The pane then shows the
whole board, so the chat gets one line in its place, whether the board was
asked for or printed on your own:

**Checkout rework** ✔4 ✖1 ·1 — needs you: Convert export dates to UTC, or to the account's timezone? — UTC / account

- The title in bold, then the symbols counted: the steps table's when the
  board has one, else the queue's, each symbol with its count, none at 0.
- Then the Needs you question and its answers as the board has them, or
  nothing more when nothing is needed.
- Nothing above it, no tables, and at most the two lines below it the board
  allows.
- When the command printed no `pane` (no pane on screen, or the write was
  refused or failed), print the whole board as usual.
- When the user asks to see the board here ("print it here", "show the
  board in chat", "details" with no row named), print the whole board.
  Details of one row are answered as under Details on request.

## Where the state comes from

Use what this session already knows first. When resuming or unsure, read it
rather than recall it:

- Any run ledger or state file a workflow tool in this session keeps for
  the branch — phase, PR number, pass counts, stop reason.
- `git status`, `git log`, and `gh pr view` / `gh pr checks` for the branch.
- Any plan or spec the session is working from, for the queue order.

If a fact cannot be read, the row says `unknown`, never a guess.
