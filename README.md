# Staz's skillz

[![leak-check](https://github.com/stazcp/skillz/actions/workflows/leak-check.yml/badge.svg?branch=main)](https://github.com/stazcp/skillz/actions/workflows/leak-check.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**A stack that augments your harness with superpowers.**

Claude Code plugins I use every day, for personal and work projects. Each one
is a skill, an agent or a mod you install on its own; none needs the others,
except where the table says so.

| Plugin | What it does |
|---|---|
| [orc](#orc) | An orchestrator: your main session keeps the work and hands a piece to a cheaper or stronger model only when that pays off |
| [orc-ledger](#orc-ledger) | Optional mod for orc: a row above the prompt showing the agents it has out right now, and a tree of them on request (needs orc) |
| [brain](#brain) | Save notes to, and recall them from, your Obsidian vaults |
| [dream](#dream) | Consolidate memory notes the way sleep does: merge, retire, index, from a plan you approve |
| [review-pr](#review-pr) | Review someone else's pull request with an agent at your side, and approve the draft before anything is posted |
| [presentation](#presentation) | Turn a dense doc or issue into a short animated HTML explainer |
| [standup](#standup) | A Yesterday / Today / Blockers report from your real GitHub activity |
| [coach](#coach) | A career coach with memory, kept in your brain vault (needs brain) |
| [pulse](#pulse) | A markdown status board in the terminal for multi-step work |
| [pulse-live](#pulse-live) | Optional mod for pulse: a row above the prompt that is current at every turn end, the whole board in a pane, and one record per chat on disk |
| [bro](#bro) | Say the last reply again, plainly, when it ran long or got technical |
| [executioner](#executioner) | Take an issue to a draft PR that CI and every reviewer have cleared, unattended; never merges (standalone; uses orc's tiers and `/autopilot` if installed) |
| [verify](#verify) | A one-shot check of your current change that says how well it was verified |
| [wrap](#wrap) | Clean up worktrees and branches once their PR is done, from a dry-run table; never removes anything that could lose work |
| [autopilot](#autopilot) | Carry a branch to a merge-ready PR unattended: review, raise, then work reviewers and CI, capped and resumable; never merges unless asked (cleans up with wrap if installed) |
| [codemap](#codemap) | Internal docs for any codebase, for people and agents: how it works, a folder map, diagrams, where every claim names its file and a script fails CI when one goes stale |

With orc and orc-ledger installed, the prompt shows what is out right now:

```
◆ orc  strong 1 · max 2
```

## Install

```
/plugin marketplace add stazcp/skillz
/plugin install orc@staz
/plugin install brain@staz
/plugin install dream@staz
/plugin install review-pr@staz
/plugin install presentation@staz
/plugin install standup@staz
/plugin install coach@staz
/plugin install pulse@staz
/plugin install bro@staz
/plugin install executioner@staz
/plugin install verify@staz
/plugin install wrap@staz
/plugin install autopilot@staz
/plugin install codemap@staz
```

Or, from a checkout of this repo, install them all in one go:

```sh
scripts/install.sh              # every plugin
scripts/install.sh --with-mods  # every plugin, plus the optional mods
```

Mods are optional. A mod is a plugin that runs code inside Claude Code, to
change its interface or to watch a session. There are two here:
[orc-ledger](#orc-ledger), a status row for orc, which needs Claude Code
2.1.329 or later, and [pulse-live](#pulse-live), a status row for pulse,
which needs 2.1.332 or later. They are early access, so the plain
install leaves them out. `--with-mods` adds them to an existing
install and leaves out, with a note, any mod your Claude Code is too old for.
`claude plugin uninstall orc-ledger@staz` takes one off again, and `--dry-run`
prints the commands without running them.

## orc

orc is short for orchestrator.

Your main session keeps doing the work. It hands a piece to a tier agent only
when that pays off:

- the piece would fill your context with output you won't need again, such as a broad search or a log dig
- it needs a cheaper model, or a stronger one, or a different effort level
- it splits into independent pieces that can run in parallel

When a piece qualifies, orc asks you first and recommends an option. You can
also ask for a handoff at any time: "hand this off", "send it to tier-fast",
"fan this out", or "prototype this" for 2-4 competing versions to pick from.

### Use it

| | |
|---|---|
| `/orc` | Turn handoffs on for this session |
| `/orc <task>` | Get handoff options for one task right away |
| `orc off` | Back to a plain session |
| `claude --agent orc:orchestrator` | Handoffs on from the first turn, for the whole session |

`/orc` is the easy way to try it, because nothing changes until you ask.
`--agent orc:orchestrator` puts the rules in the system prompt, so they hold better
over long sessions.

### Tiers

| Agent | Model, effort | For |
|---|---|---|
| `orc:tier-cheap` (experimental) | Haiku | Lookups, and mechanical commands where the exact command is given. Never edits. |
| `orc:tier-fast` | Sonnet, low | One or two files, an obvious change, a summary |
| `orc:tier-strong` | Opus, medium | Several files, debugging with a repro, tests |
| `orc:tier-max` | your session's model, high | Unclear goal, no repro, or high stakes |
| `orc:tier-strong-wide`, `orc:tier-max-wide` | as above | Same, but may fan out to lower tiers and to parallel searches |
| `orc:tier-all-out` | your session's model, max | Only when you ask for it |

Start your session on Opus, or on Fable if your account has it. Each subagent
starts cold, with roughly 15–25k tokens of context. orc routes on one test,
"do I already have what I need?": answering, drafting, deciding and git/PR
actions stay in your session; anything that reads, searches or runs goes to a
worker, so your context keeps only conclusions.

For a Workflow that edits, your session assigns the issue and creates a
branch and worktree per item (or one for the run) first; stages that edit one
after another share it, and only agents editing the same worktree at the same
time get their own. A page or
diff with many claims gets a review: 2-3 reviewers with different lenses
return findings, a fixer re-checks each one before applying it, and a
verifier closes. Each item comes back as one small record (path, findings
applied and rejected, what is left). Suspected vulnerabilities go in a
`private` field that never reaches the edited files, commit messages or PR
bodies, and they keep the item open until you decide.

## orc-ledger

An optional mod that shows what orc has out right now. While routing is on it
draws one row above the prompt with the tier agents still running, per tier,
and nothing when there are none:

```
◆ orc  strong 1 · max 2
```

`/orc-tree` opens a tree of those agents under the row, nested by who started
whom, with a workflow as one line and its stages still out under it; the same
command hides it again. It only watches: it never blocks a call or adds
anything the model reads, so orc routes the same with or without it.

```
/plugin install orc-ledger@staz
```

It needs orc installed, and Claude Code 2.1.329 or later. See
[its README](plugins/orc-ledger/README.md) for what turns the row on and off.

## brain

Save notes to your Obsidian vaults, and recall them, from inside a session.
It handles more than one vault, for example one per job and a personal one,
and won't write one vault's notes into another.

| | |
|---|---|
| `/brain <text>` | Save a note. "Save that" works, because it reads the conversation |
| `/brain ? <query>` | Answer from your notes, citing each note it used |
| `/brain session` | Write up this conversation: decisions, findings, open questions, links |
| `/brain @<vault> …` | Use a vault other than the default |
| `/brain --setup` | Find your vaults and write a spec for each |

Each vault has a short spec at `~/.config/brain/<name>.md` (or under
`$BRAIN_HOME`) that sets its path, what belongs in it, how files are named and
filed, and whether it commits to git. `~/.config/brain/active` holds the
default vault's name; an `active.local` next to it wins, for a machine that
should default to a different vault. Run `/brain --setup` to write the specs, or copy
[`vault-template.md`](plugins/brain/skills/brain/vault-template.md).

If a vault's spec names a git remote, brain pushes after each commit, but only
once [gitleaks](https://github.com/gitleaks/gitleaks) finds no secrets in it.
Without gitleaks it commits and doesn't push.

It isn't tied to Obsidian. Any folder of Markdown notes works, such as a
Logseq or Foam graph, or a plain folder in a git repo. `--setup` only finds
Obsidian vaults by itself, so give it the folder's path for anything else. If
your tool doesn't read `[[wikilinks]]`, set the link style in the spec's
Conventions section.

## dream

Consolidate and organize a pile of memory notes the way sleep consolidates a
day. It works on Claude's auto-memory, a `brain` vault, or any folder of
Markdown.

| | |
|---|---|
| `/dream` | Ask which memory files or collections to improve |
| `/dream memory` | Claude's auto-memory for the current project |
| `/dream @<vault>` | A `brain` vault, following that vault's spec |
| `/dream <path>` | Any file or folder of Markdown |
| `/dream … --plan-only` | Write the plan and stop |

It reads everything, checks claims it can check, then groups notes by topic,
merges near-duplicates, resolves contradictions (newer wins), retires
superseded entries, makes dates absolute and links related notes. A big
collection gets an index or table of contents, which it keeps in sync. It
takes a backup and shows you a plan first, and changes nothing until you say
so. A vault never loses a note: superseded ones are archived or marked.

## review-pr

Review someone else's PR with an agent at your side, including code in a
language you don't read well.

`/review-pr <pr>` explains what the PR does in plain terms, with a glossary in
a language you do know. It reviews the PR against the repo's own docs and your
notes (through `brain`, if you have it), and has a separate agent try to break
each finding before you see it. Each finding comes with a what-could-go-wrong
story, a trace you can click through, and the author's likely pushback. It
drafts the review in your voice and posts nothing until you say so.

## presentation

`/presentation <source>` turns a dense doc, page, issue or topic into a short
animated step-through HTML explainer: 8 to 12 scenes, one diagram each, built
only from the source, with Confirmed / Likely / Not known chips so the reader
can see what is solid. It writes one self-contained file and never publishes.

## standup

`/standup` builds a Yesterday / Today / Blockers report from your real GitHub
activity (PRs, issues, commits). Plain text to read out or paste; it never
posts.

## coach

`/coach` is a career coach with memory. Before it says anything it reads your
career notes and your last three coaching sessions from your brain vault.
It opens by asking about last time's commitments, asks questions before it
gives advice, gives a straight opinion when you ask "wdyt", and holds you to
your own stated goals. When you're done it saves the session (what came up,
decisions, dated commitments) back to the vault through brain.

| | |
|---|---|
| `/coach [topic]` | A session: decisions, mock interviews, negotiation role-play, promotion, check-ins |
| `/coach review` | Patterns across sessions: commitments kept, recurring themes, what's stuck |
| `/coach --setup` | Pick the vault, the standing career notes and the sessions folder |
| `claude --agent coach:coach` | A whole session as a coaching session, from the first turn |

`/coach` drops a coach into whatever session you're in. `--agent coach:coach`
makes the whole session a coaching session: the rules sit in the system
prompt, so they hold over a long talk, and it has no web, MCP (Slack, GitHub
and the like) or subagent tools. Its file and shell tools can still reach any
path, so keeping the session inside the vault (and the vault's git remote,
when brain pushes) is by instruction, not enforced.
Pass `--setup` or `review` as the first message. A shell alias makes it one
word: `alias coach='claude --agent coach:coach --model opus'`.

Say "off the record" at any point and nothing is saved. Its config is
`coach.md` in `$SKILLZ_CONTEXT` (default `~/.config/skillz`); see
[`coach-template.md`](plugins/coach/skills/coach/coach-template.md). It needs
brain set up first.

## pulse

`/pulse` prints a compact markdown status board in the terminal for multi-step
work: the queue of units, the steps of the active one, and the one decision
that needs you. Say "status" or "where are we" and it prints too, and it
reprints on its own when something changes (a step finishes or fails, a PR is
raised or merged). `✔` only for what it saw pass, no prose above the board,
and detail only when you ask for a row. Finished units stay in the queue as
`✔` rows with their end state (`merged`, `closed`, `done`); on a long queue
they collapse into one `✔ +N done` row.

```text
╭─ Report exports ─────────────────────────────────────────╮
│                                                          │
│  ◆  1  CSV export                needs you               │
│  ·  2  PDF export                queued                  │
│  ·  3  Email delivery            queued                  │
│                                                          │
├─ Layer 1 ────────────────────────────────────────────────┤
│                                                          │
│  build    ✔  done                                        │
│  tests    ✔  212 passing                                 │
│  browser  ✔  export downloads in 2s                      │
│  review   ✖  dates show in the wrong timezone            │
│  PR       ·  not raised                                  │
│  merge    ·  —                                           │
│                                                          │
├─ Needs you ──────────────────────────────────────────────┤
│                                                          │
│  Convert export dates to UTC, or to the                  │
│  account's timezone?                  UTC / account      │
│                                                          │
╰──────────────────────────────────────────────────────────╯
```

It also keeps the board in a file, stamped with the chat that wrote it, so
other tools can show it, one file per chat: `pulse/<session id>.json` under
`$TMPDIR`, which the sandbox always lets it write, when that folder is yours
alone (macOS's and the sandbox's are), else under
`${XDG_CACHE_HOME:-$HOME/.cache}`; never committed, and never in `.git` or
`~/.claude`, which the sandbox protects. It never writes into a folder
another user can write: `pulse/` is made for you alone (mode 700). Where
neither folder is yours alone (say, a `~/.cache` left group-writable by a
umask of 002, common on Debian, Ubuntu and RHEL), it writes no file and
prints the board as usual; `chmod g-w ~/.cache`, or
`mkdir -m 700 ~/.tmp && export TMPDIR=~/.tmp` in your shell profile, gives
it one. Only the main conversation
writes it, never a subagent. That write is one Bash command:
a session that asks before running Bash asks for it too, and when it is
refused pulse prints the board and skips the file. While
[pulse-live](#pulse-live)'s pane is on screen, the board is in it, so the
chat gets one line in its place (title, symbols counted, the question)
unless you ask to see the board there.

## pulse-live

An optional mod for [pulse](#pulse): where the chat stands, in one row above
the prompt, with no `/pulse` typed.

```
◆ lumen  Search rework  ✔3 ▶1 ✖1  needs you: Fix locale here or later?
```

| | |
|---|---|
| `/pulse-live` | Show the board in a pane, asking for one when the chat has none; again to minimize it, again to hide it |
| `/pulse-live answer <n>` | Send one of the answers the board's question offers, by its number or its words |

When a session starts and at every turn end, code reads the board pulse last
wrote, plus what it can read for free (branch, changed files, the PR and its
checks, agents out). The row shows the board's title (or the chat's name,
once you `/rename` it), its symbols counted and its question, or with no
board the branch, PR checks, turn and agents out; last, the context window's
fill and the session's estimated cost as Claude Code counts them
(`ctx 42%  ~$1.87`). A board written well before
the rest was read says how old it is. The question shows only while it is
still open: the chat's main conversation wrote it, in this session, after
your last prompt. Answer it any way, typed or pressed, and it goes; a
subagent's board, another chat's, or one from before a resume never asks. In the pane
the question's answers are buttons: click one, or press its digit, and it is
sent as your next prompt, only ever an answer the board offers. Opened on a
chat with no board, the pane asks the model for one, so `/pulse` need not
follow, and while the pane is on screen pulse prints one line in the chat
instead of the board. The same
record is kept per chat in `~/.claude/pulse/sessions/`, for a board app to
read. It watches, and acts only on your own press or command; with
orc-ledger installed too, each keeps its own row.

```
/plugin install pulse-live@staz
```

It works without pulse, with no board to show, and needs Claude Code 2.1.332
or later. See [its README](plugins/pulse-live/README.md) for the row, the
pane, the record's shape and how to read it.

## bro

`/bro` says your last reply again, plainly, when it ran long or got technical:
the answer or the one thing to do first, then a few short sentences, and the
question you were asked, if any. It runs no tools and adds nothing new. It
only runs when you type it. Adapted from the `bro` skill in cursor/plugins
(pstack, MIT).

## executioner

Take an issue to a draft PR and stay out of your way until a human is needed.

| | |
|---|---|
| `/executioner <issue>` | Run the issue to a draft PR with CI green and all review feedback addressed |

It checks nobody else is already fixing the issue, cuts a worktree, has a
strong agent (an `orc` tier, if you have orc) implement, test and verify the fix, then shepherds the
PR through CI and review (via `/autopilot` if you have it). A stuck agent escalates to a stronger one before you
hear about it. It never merges.

## verify

`/verify:verify` checks the change you have now, once, the way an engineer
double-checks before submitting: the uncommitted work, or with a clean tree
the branch's diff against the default branch; `/verify:verify <path | range | PR>`
names something else. Type the plugin prefix: a bare `/verify` runs the
`verify` skill built into Claude Code, not this one. It uses the strongest check there is (an existing test,
then a new test kept in the repo, then a throwaway check, then reading the
change back), adds a test only for new behaviour or an untested bug fix, and
checks frontend changes in a browser when it has browser tools. It never fixes
the change, commits or pushes, and never touches your files, index, stash or
branch, not even for a moment; the only thing it leaves behind is a new test file it
added. A problem that was already there gets one line, not a fix.

The report labels each claim measured, inferred or guess, says what could not
be verified, and ends with a line other skills can route on:

```text
VERIFIED: yes | partial | no
```

`yes` means a passing check exercised the change; `partial`, only weaker
checks were possible (reading it back alone) or only part of the change was
exercised; `no`, a check of the target failed (even if another passed) or
there was nothing to check at all. A commit range or PR that is not the checked-out
HEAD is read, not run, so it gets at most `partial`.

## wrap

Clean up after a PR or task is done, so worktrees and branches don't pile up.

| | |
|---|---|
| `/wrap` | The repo you are in: show what it would remove, then ask |
| `/wrap --all [DIR]` | Every repo under DIR (default: the folder holding this repo, where sibling worktrees live) |
| `/wrap <path> ...` | Those repos, or every repo under those folders |
| `/wrap --yes <branch>` | Remove just that branch and its worktree without asking, for chaining |
| `/wrap --note` | Also write a done / open / decisions note to `~/.wrap/notes/`, outside any repo |

It finds worktrees and local branches whose PR merged or closed, whose
upstream is gone, or that are fully merged into the default branch. PR state
comes from `gh`, so squash merges count. It prints a dry-run table first
(branch, PR and state, action, reason) and removes only on your OK or
`--yes`, with `git worktree remove` (never `--force`) and `git branch -D`.

Kept every time, with the reason: a worktree with uncommitted or untracked
changes, a branch with commits on no remote or after its PR's last head, a
branch with an open PR, the primary worktree, the current branch and the
default branch. Remote branches are only offered, and only when the PR merged,
the repo didn't delete them and the tip is still the PR's head; wrap asks about
them in the same question as the local cleanup. A remote branch left behind
after its local branch went shows with `/wrap <branch>`. A skill that carries a PR to merge can end
with `/wrap --yes <branch>` once it sees the merge.

Last, it suggests a `/compact` line to run (keep the open items, drop what was
just wrapped), since the model can't run `/compact` itself. It skips this for
short conversations and `--yes` chained runs.

The finder is a small Python script, `plugins/wrap/skills/wrap/scripts/wrap.py`
(`scan` and `apply`), with unit tests in `plugins/wrap/tests`. `git worktree`
and `gh` may need to run outside a sandbox; wrap says so rather than working
around a denial.

## autopilot

Carry a branch from working tree to merge-ready without babysitting it.

| | |
|---|---|
| `/autopilot` | Review the branch until the findings stop, raise the PR, then work its reviewers and CI until nothing is left |
| `/autopilot <pr>` | Skip straight to carrying an existing PR |
| `/autopilot --auto-merge` | Also let it land: wait for the repo's own auto-merge, or merge it when nothing else will |
| `/autopilot --no-review` / `--draft` | Skip the review phase / raise the PR as a draft |
| `/autopilot --max-review <n>` / `--max-pr <n>` | Change the caps (default 3 review passes, 8 acting PR passes) |
| `/autopilot --resume` / `--abort` / `--status` | Carry on, close out or read a run from its ledger |

It owns the loops and the stop rules, nothing else. Each of its three roles
(review, create-pr, fix-pr) is filled by the repo's own skill when the repo
ships one, read from the default branch and never from the branch under
review, then by a skill in a `skill-paths` entry that belongs to this repo,
then by an installed one that runs unattended, and last by a bundled
fallback written for plain `git` and `gh`. It says which filled each role
before starting.

Every loop is capped, and a cap that trips is a report, not a retry: it stops
when a fixed finding comes back, when the count stops dropping, on a
security, data or public-contract question, or when a fix would widen the
change, and says which. A merge-ready PR goes back to you with the merge
command in the repo's own strategy, unless you passed `--auto-merge`. Once the
PR has merged, it runs `/wrap --yes <branch>` if you have
[wrap](#wrap), and says what that removed.

The ledger, one file per run, lives outside every repo at
`$SKILLZ_CONTEXT/autopilot/` (default `~/.config/skillz/autopilot/`), so a run
in a fresh session can resume where the last one stopped.

## codemap

Internal docs for a codebase, written for the people and agents who change
it: what each part does, where it lives and how the parts talk.

| | |
|---|---|
| `/codemap` | Survey the repo and write the doc set under `docs/internal/` |
| `/codemap <folder>` | Write or refresh the page for one part: for monorepos, or to fill a set in one area at a time |
| `/codemap update [page]` | Re-check only the pages that name code changed since they were checked |
| `/codemap check` | Run the checker and report; reads no code, edits nothing |
| `/codemap check --install` | Copy the checker into the repo so CI can run it |

The set is an index with a "where things are handled" table, an architecture
page with small Mermaid diagrams, an annotated folder map, a page per part
on larger repos, the data model, how-to-extend recipes, decisions, and a
short block in `AGENTS.md` that sends agents to the index first.

Docs are only useful while they are true, so every claim names the file
that proves it, as a path from the repo root with the function after a `#`
(`src/billing/invoice.ts#closeInvoice`), and each page records the commit it
was checked against. What could not be confirmed in code becomes an open
question, and what the README promises but the code lacks goes on its own
"planned" page, never among the facts.

That makes staleness checkable without a model. The checker fails on a named
path or symbol that no longer exists, a broken link, a page with no stamp, a
secret-shaped string or a value from a local env file, and warns on a
diagram that is likely not to render. `update` diffs the code from each
page's own commit and re-reads only what that page names.

It reads env variable names, never values, and skips anything the repo's
agent-ignore files list. It never writes over docs it did not write: with
hand-written pages already in the target folder, or a hand-written set of
the same kind anywhere else in the repo, it writes nothing, lists them and
asks whether to keep and check yours, write beside it or replace it. In
`AGENTS.md` and `CLAUDE.md` it only ever touches its own marked block, and
adds that block to a file you wrote only after asking. It does not commit;
the pages are drafts until someone who knows the code has read them.

The script is `plugins/codemap/skills/codemap/scripts/codemap.py`
(`survey`, `check`, `drift`, `stamp`; Python 3.9+, no packages), with unit
tests in `plugins/codemap/tests`.

## Private settings

Some skills read optional private settings from one folder: `$SKILLZ_CONTEXT`,
or `~/.config/skillz` when that is unset. Every file in it is optional; with
none, the skills fall back to safe defaults.

| File | Read by | Holds |
|---|---|---|
| `prefs.md` | standup | `github_user`, `gh_orgs`, your main focus |
| `notes.md` | standup | standing input GitHub can't see: non-PR work, blockers, time off |
| `presentation.md` | presentation | default output folder, how to save there, audience default |
| `coach.md` | coach | the career vault, standing notes, sessions folder, preferences |
| `skill-paths` | autopilot | extra folders to look for a repo's create-pr, fix-pr and review skills, one per line |
| `autopilot/` | autopilot | one ledger per run, written by autopilot itself |
| `private-terms` | `scripts/leak-check` | strings that must never reach this public repo, one per line |
| `hooks/pre-push` | git, via `core.hooksPath` | the installed pre-push leak check ([docs/leak-check.md](docs/leak-check.md)) |

Keep the folder wherever you keep private config (a dotfiles repo, say) and
symlink it to `~/.config/skillz`. `brain` keeps its vault specs separately, in
`~/.config/brain`.

## Development

Each skill plugin has a `claude plugin eval` suite, and a mod has unit tests.
wrap's and codemap's scripts also have unit tests: `python3 -m unittest discover -s plugins/wrap/tests`
(or `plugins/codemap/tests`).
`scripts/eval-changed.sh` runs the suites of whatever a branch changed, and CI
runs it on every pull request. See [docs/evals.md](docs/evals.md).

This repo is public and the notes the skills read are not, so a leak check
blocks any push, pull request or commit that would publish a term from a
private list. See [docs/leak-check.md](docs/leak-check.md).

[CONTRIBUTING.md](CONTRIBUTING.md) has the short version of both.

## License

MIT
