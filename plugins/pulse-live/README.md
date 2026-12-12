# pulse-live

Shows where a chat stands without asking the model: a row above the prompt
that is always current, the board in a pane when you ask for it (or on its
own in an orc session), with its question's answers to press, and one record per chat on disk for a tool
outside the conversation.

```
◆ lumen  Search rework  ✔3 ▶1 ✖1  needs you: Fix locale here or later?
```

All three are the same record, read by code when Claude Code starts a session
and again at every turn start and turn end of the main conversation. Nothing
here costs a token, and you never type `/pulse` to bring it up to date.

## The row

One row above the prompt, drawn from the record as last written.

With a board ([pulse](../pulse) has printed one in this chat):

```
◆ lumen  Search rework  ✔2 ▶1 ✖1 ·1  12m old  needs you: Fix locale here or later?  /pulse-live to answer
```

- the product, and the chat's name if you have set one with `/rename`, else
  the board's title, unless it only repeats the product. The name is read
  afresh at every write, so a rename shows from the next turn start or end;
- the board's symbols counted: over the steps table when the board has one
  (the work in hand), over the queue when it does not;
- `12m old`, only when the board lags: it was written a minute or more before
  the record's other facts were read, so it may no longer be true. The age is
  `updatedAt` less `board.writtenAt`;
- the board's question while it is still open (below), which is what is
  cut first when the row runs out of room;
- `/pulse-live to answer`, when the question has answers to pick from and
  the row has the room left;
- `ctx 42%  ~$1.87` last: the session's context window fill and what it has
  cost so far, as Claude Code itself counts them (the status line's figures,
  from `$.session.usage()`). The cost is Claude Code's own estimate, not the
  bill, so it carries a `~`; on a subscription, usage inside the plan is not
  billed in dollars. The fill turns the warning colour at 80% and the error
  colour at 95%. Either is left out while Claude Code has no figure for it
  (no fill before the first response, no cost where the host keeps none).
  It is cut before the question when the row runs out of room.

With no board (pulse has not printed one in this chat):

```
◆ lumen  feat/search  #12 ✔2/3  idle  1 agent out  ctx 42%  ~$1.87
◆ scratch  idle
```

- the branch, and its PR with the checks passed over the checks counted, or
  how the PR ended once it is no longer open;
- `working` while a turn runs, otherwise how the last one ended: `idle`,
  `aborted`, `error` or `refusal`;
- agents still out, as of the last turn end;
- the context fill and the cost, as above.

Whatever the record lacks is left out, so outside git the row is the folder
and the turn. The row is always one row, cut to the width it has.

While the pane is up the row is not drawn: the pane has all of it, and
nothing is on screen twice. That holds for a pane behind another pane's tab
too, which `/pulse-live` brings back to the front. It is this plugin's own row. Another mod's row,
such as [orc-ledger](../orc-ledger)'s, is drawn with it: neither takes the
other's place. A chat begun with `/clear`, or picked up with `/resume` inside
a running session, has no row until its first turn starts, and a hosted
session has none at all.

## The pane

`/pulse-live` shows the board in a pane. Again minimizes it, and a third time
hides it. Beside the transcript, where there is room, it is the whole board:

```
 ◆ lumen  Search rework                ctx ▰▰▰▱▱▱▱▱ 42% · ~$1.87  m: minimize
feat/search │ 2 changed │ 2 ahead │ #12 ✔2/3
─ Queue ─────────────────────────────────────────────────────────────────────
◆ Search   needs you  #12
· Filters  queued     #13
· Sorting  queued     #14
· Paging   queued     #15
─ Steps ─────────────────────────────────────────────────────────────────────
✔ build   done
✔ tests   40 passing
✖ review  results ignore the locale
▶ PR      being raised
· merge   —
╭───────────────────────────────────────────────────────────────────────────╮
│ Needs you: Fix locale here or later?                                      │
│ 1: here  2: later                                                         │
╰───────────────────────────────────────────────────────────────────────────╯
```

Top to bottom: the product and title on a band of their own, tinted with
your theme's fill for your prompts so it reads in light and dark, with the
context fill and cost at its right, where nothing else moves them, then the
pane's `m` control; then a strip of what code read for free; then the queue
and the steps as pulse printed them, each under a labelled rule; and the
question, framed in the warning colour with its answers. The fill is a meter
in any pane 30 cells wide or more (green, then the warning colour from 80%
and the error one from 95%, as the figure is), and `ctx 42%` alone in a
narrower one. Where the band is short of room the title is cut first and the
control shortens to `m: −` (`m: +` minimized), and the meter stays whole.
A strip too long for one line wraps between its facts, so no `│` ends or
starts a line, and a fact too long for a line of its own, such as a long
branch in a slim pane, is cut. A table's name column is as wide as its longest name while
the column after it has the room; where the two do not both fit, the name
keeps at least about 45% of the width (all of it, if shorter) and the column after
it has the rest. Whatever is still too long is cut. References are links. A terminal with no links of its
own spells the address out after the reference, which is why the reference
is the last column. A surface with no such fill for the band draws its own.

Above the prompt rows are scarce, so each table is cut to what matters now:
the row to look at first (one waiting on you, else a failed one, else a
running one) and the two after it, with a count of the rest. That keeps it
to about a dozen lines:

```
 ◆ lumen  Search rework           ctx ▰▰▰▱▱▱▱▱ 42% · ~$1.87  m: minimize
feat/search │ 2 changed │ 2 ahead │ #12 ✔2/3
◆ Search   needs you  #12
· Filters  queued     #13
· Sorting  queued     #14
+1 more
✖ review  results ignore the locale
▶ PR      being raised
· merge   —
+2 more
Needs you: Fix locale here or later?
1: here  2: later
```

There the parts follow one another with no rule or frame, so no row is
spent on them. Minimized, it is the head on its band with the symbols
counted and the context fill and cost, the row to look at first, and the
question:

```
 ◆ lumen  Search rework  ✔2 ▶1 ✖1 ·1     ctx ▰▰▰▱▱▱▱▱ 42% · ~$1.87  m: expand
◆ Search  needs you  #12
Needs you: Fix locale here or later?
1: here  2: later
```

Claude Code decides where a pane sits: beside the transcript on a fullscreen
terminal of 110 columns or more, above the prompt otherwise, where it gets a
third of the screen. Its close mark hides it too. How it stands (whole,
minimized, hidden) is kept for the session.

### Opened on its own in an orc session

In an orc session the pane opens without `/pulse-live`, in the same state
`/pulse-live` leaves it (`pane: full` in the record), so pulse prints its one
line in the chat from the first board on. An orc session is one Claude Code
runs as orc's agent (`claude --agent orc:orchestrator`, which the engine
reports as the session's agent), or one where orc's skill was loaded
(`/orc`). The skill is heard loading three ways: the skill's own prompt, the
main conversation's call of the Skill tool for `orc:orc`, and your own
`/orc:orc` (heard only when the engine says it is yours, as for closing a
question below: from pulse-live 0.6.4 an `/orc:orc` prompt of no known origin,
or relayed by a channel, does not open it on its own, though the skill's own
prompt still does if it loads), so the pane still opens where managed settings put a hook of
their own ahead of this mod's that keeps the first from it. It opens as the
session starts, or as the skill loads; where no surface draws a pane yet, it
is shown at the first turn start one does.

It opens once per chat. Minimize or hide it as ever: a pane you hid, or
closed by its mark, stays closed for the rest of that chat, through reloads
of this mod; one you opened or closed with `/pulse-live` before it opened is
left to you too. A new chat (`/clear`) in a session run as orc's agent opens
it again; one in a session that only loaded the skill does not, until the
skill is loaded there. Opened on its own it asks for no board: nothing is
sent that you did not send. Any other session is unchanged.

### Answering the board's question

When the board's question lists its answers, each is a button under it.
Picking one sends exactly that answer as your next prompt. The model reads
it bare, as your words, and on a Claude Code that lets a prompt carry the
act behind it, the turn it starts counts as yours; the transcript marks it
as sent by this plugin either way:

- **Click it**, in a terminal that reports clicks (Claude Code's fullscreen
  layout does). A click works with the keyboard still at the prompt.
- **Or press its digit**, once the pane has the keyboard: ctrl+x tab gives it
  that, Esc gives it back. `m` there minimizes and expands the pane.
- **Or type `/pulse-live answer 2`**, or `/pulse-live answer later`, which
  needs no pane at all.

What can be sent is held tight, since the model wrote the list and the
answer goes out under your name:

- only an answer the board offers now, by its number as the pane numbers
  them or by its own words; never free text;
- an answer is not offered at all if it opens with `!`, `/` or `#` (which the
  prompt reads as a shell command, a slash command or a note), or holds a
  control character, a line break, or anything you could not see on its
  button: a mark that reorders text, a zero-width or tag character, a
  variation selector, or the end of an answer longer than 40 cells, which a
  button would cut. The pane says how many were held back. A list that is
  not all strings is no list;
- nothing is sent while a turn is running: the pane says so, and the buttons
  stay;
- one answer per question. Once sent, the answer is your prompt, so the
  question closes with it and there is nothing left to press. If the send
  fails, the pane says so and the buttons come back.

### When a question shows

A stale question is never on screen. The board's question shows, in the
row, the pane and the record, only while all of these hold:

- the board is this chat's own: its file is this chat's, and it names this
  chat;
- this chat's main conversation wrote it, in the pulse skill's own Bash
  call, which this mod watches. Subagents share the chat's id, so the file
  alone cannot say who wrote it: a board left changed by a subagent's call
  of a tool that writes files (Bash, PowerShell, Edit, Write, NotebookEdit)
  is not this chat's at all. The main conversation's pulse call vouches only
  for the board its own command carries: the file it leaves must say what
  that call's heredoc says, but for the time and chat id pulse stamps in.
  Each such call replaces the last one's vouch, so a board anyone else
  wrote over it, even while that call ran and even an older board of this
  chat's copied back, shows but asks nothing, and subagents busy with other calls alongside take nothing away
  (from pulse-live 0.6.3; before, any such call kept the question off). Pulse 0.6.0
  says in its call where it wrote the board, and only the main
  conversation's word for that is taken. Calls of the Skill tool are watched
  too, but only to hear orc's skill load. Calls of every other tool go
  unwatched, so the mod leaves their background and live output as they
  are; a board one of those leaves shows, asking nothing;
- it was written after your last prompt. Any prompt of yours closes it:
  typed in the chat, pressed on a button, or sent with `/pulse-live answer`.
  Only a prompt the engine says is yours counts: your Enter at the prompt,
  your Remote Control client, the SDK host's own turn (the desktop app's),
  your ping from Slack, or another plugin's message sent as yours. Anything
  else does not, and is not a last prompt a board must be newer than either:
  a notice the session gets (an agent done, a timer, another session's
  message, the desktop app's "finished a turn"), a message an MCP channel
  relays, a follow-up to your own action, a prompt with no origin the engine
  can place, and `/pulse-live` itself (from pulse-live 0.6.4; before, a
  prompt the engine could not place counted as yours, so such a notice
  closed the question).

Anything else shows the board with no question: a board from before a
resume, or from before a reload of Claude Code, a chat back in a worktree it
left, a board the mod did not see written. A new board from the main
conversation asks again.

### Asking for a board

Opened on a chat that has a record and no board of its own, the pane asks
for one: `/pulse-live` sends `Show the pulse board.` as your next prompt,
which brings the pulse skill, and the pane says `Asking for a board…` until
the board comes. It asks only from your own command, never on a timer or as
it draws, and at most one ask is out at a time: opening the pane again before
a turn has ended asks nothing more. The prompt goes once the command has
answered, and only if the chat is the same, no turn has started and the pane
is still up. While a turn of the main conversation runs (by its own start
and end, never the session's busy state, which background agents keep up
too) it asks nothing and says to ask for `/pulse` once the turn ends. An ask
the session does not take says so. A turn that answers with no board says
pulse 0.4.0 or later is needed where the pane reads it; one cut off says
only that it ended first. Either way the next opening asks again. A hosted
session, which has no record, is never asked for one.

While the pane is on screen, pulse prints one line in the chat in place of
the board (its title, its symbols counted and its question), since the pane
has the rest; ask it to print the board in the chat and it does. The record
says whether the pane is on screen (`pane`, below), written the moment you
open, minimize or hide it, and pulse goes by that.

With no board the pane says so, under what code did read. It follows the
record as the row does, so it is current at every turn end, and while it is
on screen it also looks for a new board every 3 seconds, so a board printed
mid-turn shows without waiting for the turn to end. It only reads; it stops
looking once the pane is hidden.

## The record

`~/.claude/pulse/sessions/<session id>.json`, one file per chat:

```json
{
  "v": 1,
  "sessionId": "0b6f…",
  "product": "lumen",
  "cwd": "/work/lumen-wt",
  "transcriptPath": "/home/you/.claude/projects/-work-lumen-wt/0b6f….jsonl",
  "updatedAt": "2026-01-01T12:00:00.000Z",
  "auto": {
    "branch": "feat/search",
    "dirty": 2,
    "ahead": 2,
    "pr": { "number": 12, "url": "https://github.com/acme/lumen/pull/12", "state": "open", "checks": "2/3" },
    "turn": "idle",
    "agentsOut": 1,
    "lastTurnAt": "2026-01-01T12:00:00.000Z",
    "terminal": { "workspace": "6f1c…", "surface": "b2a9…", "socket": "/path/to/cmux.sock" }
  },
  "board": {
    "sessionId": "0b6f…",
    "title": "Search rework",
    "units": [{ "sym": "◆", "ref": "#12", "url": "https://github.com/acme/lumen/pull/12", "name": "Search", "state": "needs you" }],
    "steps": [{ "name": "tests", "sym": "✔", "fact": "40 passing" }],
    "needsYou": { "question": "Fix locale here or later?", "answers": ["here", "later"] },
    "writtenAt": "2026-01-01T11:58:00Z"
  },
  "boardPath": "/private/var/folders/xy/…/T/pulse/0b6f….json",
  "usage": { "contextPercent": 42, "contextTokens": 84000, "contextWindow": 200000, "costUsd": 1.874 }
}
```

- `board` is what the [pulse](../pulse) skill last wrote to this chat's own
  `pulse/<session id>.json` under its `$TMPDIR` when that folder is the
  user's alone, else under `${XDG_CACHE_HOME:-$HOME/.cache}` (pulse 0.6.0
  on: the sandbox protects most of `.git` and `~/.claude`, and always lets
  its own `$TMPDIR` be written), held to the shape above, and only when this
  chat wrote it. This mod's `$TMPDIR` is not the sandbox's, so pulse's call
  prints where it wrote (`pulse-board: <path>`) and the mod takes the path
  from the main conversation's call, never a subagent's, and only when it is
  absolute and ends in `pulse/<this chat's id>.json`. Before every read of
  that file it checks, with one `ls -ldn` that follows no link, that no
  other user could have put or swapped it: the file is a plain file of
  yours, and its `pulse` folder and the folder above that are yours, real
  folders, writable by no group or other user, with no access list (`+`). A board that fails is not
  read, so one under a shared folder such as `/tmp` shows nothing. Where
  neither `$TMPDIR` nor the cache folder is yours alone (a `~/.cache` left
  group-writable by a umask of 002, common on Debian, Ubuntu and RHEL, or
  owned by root after a `sudo` install), pulse writes no file and the mod
  shows no board: `chmod g-w ~/.cache`, or
  `mkdir -m 700 ~/.tmp && export TMPDIR=~/.tmp` in your shell profile,
  fixes it. Once a
  call has said where, that file is the only one read: an older board is
  never shown in its place. Until then, it reads where an older pulse wrote:
  `pulse/<session id>.json` in this worktree's git directory (or, from a pulse before 0.5.0, the
  `pulse.json` there that the worktree's chats shared, read only when this
  chat has no file of its own), or outside git
  `~/.claude/pulse/boards/<session id>.json`. `needsYou` is there only while
  the question is still open (When a question shows, above), and a board a
  subagent wrote is left out. From an older pulse, outside git the file needs
  pulse 0.4.0 or later, and a git too old to give absolute paths (before
  2.31) has no board. Pulse stamps the file with `sessionId`, the chat it was
  written in, and a record never carries another chat's board: a second chat
  in the same worktree starts with none, so it never shows the first one's
  question. A board from a pulse older than 0.3.1, which has no `sessionId`,
  is left out the same way. `writtenAt` says how old the board is, so a
  reader can show one that lags `auto` as stale. `needsYou.answers` is a list
  of strings, or it is read as empty. Pulse writes the file with one Bash
  command, so a session that asks before running Bash asks for that too;
  refused, there is no board.
- `auto` is what code reads for free at each turn start and turn end:
  - `branch`, `dirty` (changed and untracked files) and `ahead` (commits not
    on the upstream), from one `git status`. No `branch` on a detached HEAD,
    no `ahead` without an upstream, and none of the three outside git.
  - `pr`, from `gh pr view` for the branch, asked at most once a minute and
    never waited for: the record is written first, and again when the answer
    comes. `checks` is passed over total, skipped checks left out. Absent
    when the branch has no PR, or `gh` is missing or not signed in; an ask
    that fails (no network, say) keeps the last answer.
  - `turn`: `working` while a turn runs, from the moment it starts, with
    `turnStartedAt` saying since when. Otherwise how the last turn ended:
    `idle` (it answered), `aborted`, `error` or `refusal`. `lastTurnAt` is
    when the last one ended; for a chat with no turn yet, `idle` and when it
    started. A reader tells a running turn from an idle one by `turn` alone.
  - `endedAt`: when the chat ended, written as the person leaves, a `/clear`
    or a resume takes its place, or the process is told to stop. From then
    the record has no `terminal`, and a turn the end cut off reads `aborted`.
    A chat picked up again loses the mark at its next write. A process that
    is killed outright never says it ended: `updatedAt` is the only sign.
  - `agentsOut`: agents still pending, running or waiting.
  - `terminal`: where the chat runs when it runs inside the cmux terminal,
    so a board can point back at its terminal and focus it. `surface`,
    `workspace` and `socket` are cmux's own
    `CMUX_SURFACE_ID`, `CMUX_WORKSPACE_ID` and `CMUX_SOCKET_PATH`. The block
    is there only when the surface id is set, and the other two only when
    they are; outside cmux there is no `terminal`.
- `boardPath`: the file this chat's main conversation last said, in its own
  pulse call, it wrote its board to; absent until a pulse from 0.6.0 on has.
  It is under the writer's `$TMPDIR` or cache folder, so a reader in
  another sandbox may not see the same folder.
- `usage`: the session's context fill and cost as Claude Code counts them
  (`$.session.usage()`, the status line's figures): `contextPercent` (the
  last response's input against the model's window, a whole percentage),
  `contextTokens`, `contextWindow`, and `costUsd`, an estimate as `/cost`
  totals it, not the bill. Rewritten at every turn start and turn end and
  whenever Claude Code measures the context or the cost moving. Each figure
  is left out while Claude Code has none, and the block with all of them.
- `pane`: how this chat's pane stands, `full` or `compact` while it is on
  screen, `closed` otherwise (gone, hidden behind another pane, or gone with
  a `/clear`). Written the moment it changes; `closed` once the chat ends or
  the mod is turned off. Pulse prints one line in the chat
  in place of the board only while it is `full` or `compact`.
- `name` is the chat's name as you last set it with `/rename` (the last
  `custom-title` line of the transcript), read at every write; absent for a
  chat never renamed.
- `product` is the folder name of the repository's main checkout, the same for
  every worktree of it; outside git, the folder the session is in.
- `cwd` is the folder the session is in, and `sessionId` the chat's id, which
  is also the file's name.
- `transcriptPath` is the chat's transcript, the JSON Lines file Claude Code
  keeps of the conversation, as Claude Code itself names it. A reader that
  shows the conversation opens this path and never has to work out where
  transcripts live.
- `updatedAt` is when the record was written, which is when `auto` was read.

It watches. Every hook passes its event on unchanged, a read that fails
leaves its field out, and a hook that fails is skipped, so the model and the
session behave the same with or without it. The one thing it does is at your
own press or command: it sends the answer you picked as your next prompt. A
start, a turn start or a turn end waits for git and the write, some tens of
milliseconds in an ordinary repository, and never for the network.

`board.sessionId`, `name`, `boardPath`, `usage`, `auto.turnStartedAt`,
`auto.endedAt` and the `working` value of `auto.turn` were added after the
first `v: 1` records. They are
additions: a reader of the older shape still reads these.

A chat begun with `/clear` gets its record as its first turn starts, not
before.

## Reading the record

- **A read can meet the file part written.** The write is one plain write, not
  a write-then-rename, so a reader that fails to parse the file keeps its last
  good copy and reads again.
- **`v` is the contract.** A breaking change to the shape bumps it; the types
  are in [types/index.d.ts](types/index.d.ts).
- **Nothing removes old records.** One file stays per chat ever started;
  `auto.endedAt` and `updatedAt` say which are live, and deleting any of them
  is safe.
- **Records stay on your machine.** They name your folders, branches and PRs.
  Nothing here sends them anywhere, and they are outside every repository.

## Install

```
/plugin marketplace add stazcp/skillz
/plugin install pulse@staz
/plugin install pulse-live@staz
```

Needs Claude Code 2.1.332 or later, running on your own machine (a hosted
session writes nothing), on macOS or Linux, and pulse 0.3.1 or later for the
board (an older pulse does not say which chat wrote it), 0.4.0 or later for a
board outside git and for the one line in the chat, 0.5.0 or later for a
board file of each chat's own in a shared worktree, and 0.6.0 or later for a
board under the sandbox, which `ls` and `id` vouch for before it is read
(without them it does not show). `git` gives the branch facts (2.31 or later for the
product name, and for an older pulse's board) and `gh`, signed in,
the PR; without either the record just has less in it. This
plugin is a hooks module (a "mod"), an early-access part of Claude Code that
can change between releases.

To see it work, start Claude Code in a repository: the row is there from the
start. Ask for `/pulse` and it carries the board from the next turn end on.
Then `/pulse-live` for the pane, and for the record:

```sh
cat ~/.claude/pulse/sessions/*.json
```

## Develop

```
claude plugin validate plugins/pulse-live
claude plugin test plugins/pulse-live
claude --plugin-dir plugins/pulse --plugin-dir plugins/pulse-live
```
