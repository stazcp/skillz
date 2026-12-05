# pulse-live

Keeps one record per chat on disk, so a tool outside the conversation can show
where every chat stands without asking the model. The record is written when
Claude Code starts a session and rewritten at every turn end of the main
conversation, to `~/.claude/pulse/sessions/<session id>.json`:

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
    "lastTurnAt": "2026-01-01T12:00:00.000Z"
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
  - `terminal`: the cmux workspace, surface and socket, only when the chat
    runs inside cmux, so a board can point back at its terminal.
- `product` is the folder name of the repository's main checkout, the same for
  every worktree of it; outside git, the folder the session is in.

It only watches. Every hook passes its event on unchanged, a read that fails
leaves its field out, and a hook that fails is skipped, so the session behaves
the same with or without it. A start or a turn end waits for git and the
write, a few milliseconds in an ordinary repository, and never for the
network. This version draws nothing: the record is all it makes.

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

To see it work, chat in a repository, then:

```sh
cat ~/.claude/pulse/sessions/*.json
```

## Develop

```
claude plugin validate plugins/pulse-live
claude plugin test plugins/pulse-live
claude --plugin-dir plugins/pulse --plugin-dir plugins/pulse-live
```
