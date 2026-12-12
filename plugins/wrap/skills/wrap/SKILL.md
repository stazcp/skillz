---
name: wrap
description: Clean up after a PR or task is done so worktrees and branches don't pile up. Finds worktrees and local branches whose PR merged or closed (squash merges included), whose upstream is gone, or that are fully merged into the default branch; prints a dry-run table first and removes only on the user's OK or with --yes. Never removes a dirty worktree, unpushed commits, a branch with an open PR, the primary worktree, the current branch or the default branch. Use when the user says /wrap, "clean up my worktrees", "prune merged branches", "tidy up after that PR", "we're done here, clean up", or when another skill has just seen a PR merge and calls /wrap --yes <branch>.
argument-hint: "[--all [DIR] | <path> ...] [<branch> ...] [--yes] [--note [PATH]] [--delete-remote]"
---

# Wrap

Clean up after finished work: worktrees and local branches whose PR is done.
The table is the product. Nothing is removed until the user has seen it,
unless they passed `--yes`, and nothing that could lose work is removed at
all.

The finder is `scripts/wrap.py`, next to this file (the skill's base
directory is shown when it loads). It needs Python 3.9+ and git; `gh` is
optional but needed to see squash merges. Run it with the base directory's
full path:

```bash
python3 <skill-dir>/scripts/wrap.py scan [scope] [--branch B ...]
```

## 1. Scope

| Invocation | Scope |
|---|---|
| `/wrap` | The repo you are in (all its worktrees) |
| `/wrap <path> ...` | Each path's repo; a path that is not a repo is searched two levels deep for repos |
| `/wrap --all [DIR]` | Every repo under DIR; default, the folder holding the current repo's primary worktree, where sibling worktrees usually live |
| `/wrap <branch> ...` | Only those branches (`--branch B`, repeatable), in the scoped repos |

A bare word in the arguments is a path when it names an existing directory,
and a branch otherwise. Run the script from the user's working directory (not
from the skill's folder), so relative paths resolve where the user meant them.

A repo's worktrees are scanned once, through its primary worktree (the first
entry of `git worktree list --porcelain`).

## 2. Scan (always first)

```bash
python3 <skill-dir>/scripts/wrap.py scan [paths] [--all [DIR]] [--branch B ...]
```

It runs `git fetch --prune` (pass `--no-fetch` to skip it), asks `gh pr list
--head <branch> --state all` for each branch, and prints one row per branch:
path / branch, PR and state, action, reason. Branches with nothing to say they
are finished are counted, not listed (`--all-rows` lists them); `--json` gives
the same data for you to work from.

A branch is **finished** when its PR merged (the PR state is the source of
truth, because a squash merge never shows in `git branch --merged`), its PR
closed, its upstream is gone after the prune, or it is fully merged into the
default branch. A merged branch with no commits of its own that is checked out
in a worktree may be one just cut for new work, so it stays.

A finished branch is still **kept, with the reason**, when it is:

- the default branch, the current branch, or checked out in the primary worktree
- the head of an OPEN PR (even if its upstream is gone)
- in a worktree with uncommitted or untracked changes, a rebase, merge or other
  operation in progress, or a lock
- carrying commits on no remote, or commits after its PR's last head. A merged
  PR's head counts as on the remote, since its change is in the default
  branch; a closed PR's does not, so a closed PR whose remote branch is gone
  stays.
- detached (no branch to judge it by)

Ask for nothing to be removed by hand that the table keeps. There is no flag
that overrides these, and you never pass `--force` to `git worktree remove`.

Show the table as the script prints it, then one line: how many it would
remove, how many it keeps and why in a word, and any warning it printed
(for example gh failing, so squash-merged branches stayed as "not on any
remote").

A removed worktree takes its git-ignored files with it (`node_modules`, build
output, a local env file). The table lists them as "drops ignored"; point out
any that look hand-made, such as a `.env.local`.

## 3. Remove

Without `--yes`, ask once: remove the rows marked for removal? When rows
offer a remote branch (below), ask about those in the same question, so the
user answers both at once. On yes, or straight away with `--yes`:

```bash
python3 <skill-dir>/scripts/wrap.py apply [same scope and --branch as the scan] [--delete-remote]
```

`apply` scans again, so every check runs on the state as it is at that moment,
then runs `git worktree prune`, `git worktree remove <path>` (no `--force`)
and `git branch -D <branch>` for the rows still marked. It prints what it did,
what failed and what it kept. Report that; don't retry a failed step with
force.

**Remote branches are never deleted by default.** A row says `remote:
origin/<branch> still exists` only when the PR merged, the repo did not
auto-delete the branch and the remote tip is still the PR's head. Pass
`--delete-remote` only on an explicit yes to deleting them (or when the user
passed it); `--yes` alone never deletes a remote branch. The delete is leased
to the tip the scan checked, so a branch pushed to since then stays.

A branch whose local copy is already gone but whose remote branch is not (an
earlier `apply` ran without `--delete-remote`) shows only when named:
`--branch <branch>` gives an `origin/<branch> (remote only)` row, marked
`delete-remote` under the same rule and kept, with the reason, otherwise.

## 4. Task leftovers

Offer, once, to clean what this session itself left behind, and list each item
first:

- temp files you created for this task (a PR body, a diff, a draft) in
  `$TMPDIR` or the session's scratchpad. Only files you can show you created,
  by the path you wrote; never a glob like `rm $TMPDIR/*`.
- background tasks or shells this session started that have stopped or are
  no longer needed. Stop only those you started.

Skip this section when you have nothing to name.

## Compact suggestion

The model can't run `/compact` itself, so after apply (or after the scan when
nothing was removed), end with one line suggesting the user run Claude Code's
built-in `/compact` with a focus, in a fenced code block so it copies
cleanly:

```
/compact keep: <open items, decisions, paths still needed>; drop: <the PRs/branches/worktrees just wrapped, finished tasks>
```

Build it only from what the session knows, under ~300 characters, naming items
by short name; no invented items. Skip it when the conversation is short, and
in `--yes` chained runs from other skills.

## 5. Handoff note (`--note`)

With `--note`, write a short note before removing anything:

```bash
python3 <skill-dir>/scripts/wrap.py note-path [<repo path>] [--branch B]
```

prints the path: `~/.wrap/notes/<owner>--<repo>--<branch>.md`, or under
`$WRAP_NOTES_DIR` when set; `--note <path>` names one directly. It refuses a
folder inside a git repo, so notes never land in a commit. Three short
sections, from what the session knows, nothing invented:

```markdown
# <branch> (<PR url or "no PR">), <date>

## Done
## Open
## Decisions
```

## Sandbox

`git worktree remove` and `prune` write to the primary repo's `.git`, `git
fetch` writes refs, and `gh` may fail TLS or network checks inside a sandbox.
When one is denied, say which command and give the user the exact command to
run; don't work around the denial. A scan whose fetch or gh failed still
prints, with a warning, and stays on the safe side.

## Chaining

A skill that carries a PR to merge (an autopilot or PR-monitor skill) can end
with:

```
/wrap --yes <branch>
```

once it has seen the PR merge. That removes just that branch and its worktree,
if every check above passes, and reports anything it kept. Run it from outside
the worktree being removed: the current worktree is always kept.

## Output

The scan table, one summary line, then either the question (remove these N?)
or, after `apply`, what was done and kept, then the `/compact` line when it
applies. No prose above the table.
