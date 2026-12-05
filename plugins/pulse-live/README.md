# pulse-live

Shows where a chat stands without asking the model: a row above the prompt
that is always current, the whole board in a pane when you ask for it, and
one record per chat on disk for a tool outside the conversation.

```
◆ lumen  Search rework  ✔3 ▶1 ✖1  needs you: Fix locale here or later?
```

All three are the same record, read by code when Claude Code starts a session
and again at every turn end of the main conversation. Nothing here costs a
token, and you never type `/pulse` to bring it up to date.

## The row

One row above the prompt, drawn from the record as last written.

With a board ([pulse](../pulse) has printed one in this worktree):

```
◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1  12m old  needs you: Fix locale here or later?
```

- the product and the board's title;
- the board's symbols counted: over the steps table when the board has one
  (the work in hand), over the queue when it does not;
- `12m old`, only when the board lags: it was written a minute or more before
  the record's other facts were read, so it may no longer be true. The age is
  `updatedAt` less `board.writtenAt`;
- the board's question, which is what is cut first when the row runs out of
  room.

With no board (pulse has not printed one here, or the chat is outside git):

```
◆ lumen  feat/search  #12 ✔2/3  idle  1 agent out
◆ scratch  idle
```

- the branch, and its PR with the checks passed over the checks counted, or
  how the PR ended once it is no longer open;
- `working` while a turn runs, otherwise how the last one ended: `idle`,
  `aborted`, `error` or `refusal`;
- agents still out, as of the last turn end.

Whatever the record lacks is left out, so outside git the row is the folder
and the turn. The row is always one row, cut to the width it has.

It is this plugin's own row. Another mod's row, such as
[orc-ledger](../orc-ledger)'s, is drawn with it: neither takes the other's
place. A chat begun with `/clear`, or picked up with `/resume` inside a
running session, has no row until its first turn ends, and a hosted session
has none at all.

## The pane

`/pulse-live` shows the whole board in a pane, and hides it again:

```
◆ lumen  Search rework
feat/search · 2 changed · 2 ahead · #12 ✔2/3 · 1 agent out

◆ Search   needs you  #12
· Filters  queued     #13

✔ build    done
✔ tests    40 passing
✖ review   results ignore the locale
▶ PR       being raised
· merge    —

Needs you: Fix locale here or later?
here / later
```

Top to bottom: the product and title, what code read for free, then the
queue, the steps and the question as pulse printed them. References are
links. A terminal with no links of its own spells the address out after the
reference, which is why the reference is the last column.

Claude Code decides where a pane sits: beside the transcript on a fullscreen
terminal of 110 columns or more, above the prompt otherwise, where it takes a
third of the screen and scrolls once you give it the keyboard (ctrl+x tab).
Its close mark hides it too. The row itself never grows.

With no board the pane says so, under what code did read. It follows the
record as the row does, so it is current at every turn end.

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
    "title": "Search rework",
    "units": [{ "sym": "◆", "ref": "#12", "url": "https://github.com/acme/lumen/pull/12", "name": "Search", "state": "needs you" }],
    "steps": [{ "name": "tests", "sym": "✔", "fact": "40 passing" }],
    "needsYou": { "question": "Fix locale here or later?", "answers": ["here", "later"] },
    "writtenAt": "2026-01-01T11:58:00Z"
  }
}
```

- `board` is what the [pulse](../pulse) skill last wrote to `pulse.json` in
  this worktree's git directory, held to the shape above. It is absent until
  pulse has printed a board in the worktree, and it belongs to the worktree,
  not the chat: `writtenAt` says how old it is, so a reader can show a board
  that lags `auto` as stale. Pulse writes the file with one Bash command, so
  a session that asks before running Bash asks for that too; refused, there
  is no board.
- `auto` is what code reads for free at each turn end:
  - `branch`, `dirty` (changed and untracked files) and `ahead` (commits not
    on the upstream), from one `git status`. No `branch` on a detached HEAD,
    no `ahead` without an upstream, and none of the three outside git.
  - `pr`, from `gh pr view` for the branch, asked at most once a minute and
    never waited for: the record is written first, and again when the answer
    comes. `checks` is passed over total, skipped checks left out. Absent
    when the branch has no PR, or `gh` is missing or not signed in; an ask
    that fails (no network, say) keeps the last answer.
  - `turn`: how the last turn ended, `idle` (it answered), `aborted`, `error`
    or `refusal`. `lastTurnAt` is when; for a chat with no turn yet, `idle`
    and when it started.
  - `agentsOut`: agents still pending, running or waiting.
  - `terminal`: where the chat runs when it runs inside the cmux terminal,
    so a board can point back at its terminal and focus it. `surface`,
    `workspace` and `socket` are cmux's own
    `CMUX_SURFACE_ID`, `CMUX_WORKSPACE_ID` and `CMUX_SOCKET_PATH`. The block
    is there only when the surface id is set, and the other two only when
    they are; outside cmux there is no `terminal`.
- `product` is the folder name of the repository's main checkout, the same for
  every worktree of it; outside git, the folder the session is in.
- `cwd` is the folder the session is in, and `sessionId` the chat's id, which
  is also the file's name.
- `transcriptPath` is the chat's transcript, the JSON Lines file Claude Code
  keeps of the conversation, as Claude Code itself names it. A reader that
  shows the conversation opens this path and never has to work out where
  transcripts live.
- `updatedAt` is when the record was written, which is when `auto` was read.

It only watches. Every hook passes its event on unchanged, a read that fails
leaves its field out, and a hook that fails is skipped, so the model and the
session behave the same with or without it. A start or a turn end waits for
git and the write, a few milliseconds in an ordinary repository, and never
for the network.

A chat begun with `/clear` gets its record at its first turn end, not before.

## Reading the record

- **A read can meet the file part written.** The write is one plain write, not
  a write-then-rename, so a reader that fails to parse the file keeps its last
  good copy and reads again.
- **`v` is the contract.** A breaking change to the shape bumps it; the types
  are in [types/index.d.ts](types/index.d.ts).
- **Nothing removes old records.** One file stays per chat ever started;
  `updatedAt` says which are live, and deleting any of them is safe.
- **Records stay on your machine.** They name your folders, branches and PRs.
  Nothing here sends them anywhere, and they are outside every repository.

## Install

```
/plugin marketplace add stazcp/skillz
/plugin install pulse@staz
/plugin install pulse-live@staz
```

Needs Claude Code 2.1.332 or later, running on your own machine (a hosted
session writes nothing), on macOS or Linux. `git` gives the branch facts
(2.31 or later for the board and the product name too) and `gh`, signed in,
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
