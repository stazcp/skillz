# Carrying the PR — the detail behind §5 and §7

Read this once phase 3 starts, and at §0 on a pr-only run, which is phase 3
and nothing else. `SKILL.md` §5 holds the loop and the status routing table,
which are what you need to route a pass; everything here is what you need
once a particular row comes up.

## The pr-only path — §1, the ledger, a worktree, then §5

§0 sends a run here when it was handed a PR number. It is phase 3 with three
things settled first, in that order, and none of the four is skippable.

**§1** because §5 is entirely a loop around the fix-pr role, and a run that
skipped resolution would have nothing to loop. Only fix-pr needs filling;
record the other two roles as `n/a (pr-only run)`, and `review_passes` the
same way — `0` grants a review budget on a path that has no review phase, and
`skipped` claims a `--no-review` nobody passed.

**The ledger** because `--resume` and `--status` read it and nothing else.
This path has less to record than a full run, which is not the same as
nothing, and a run invisible to its own flags is one nobody can pick up.

**A worktree** because §5 pushes from one, and getting it *after* §1 so that a
run which cannot fill fix-pr stops before creating anything.

**And the working tree you started in stays exactly as it was.** A pr-only run
holds push rights on a branch that is usually somebody else's, so a reflexive
`git commit -a` sweeps whatever that tree happened to be carrying into their
PR. Nothing there is the change under review — the PR's branch is. Commit only
paths you edited yourself to fix something the PR asked for.

## Getting a worktree on the PR's branch

A pr-only run rarely starts in one. **Take the first of these that applies**,
in order — they are ordered by how little they disturb what is already there:

1. **A worktree already on that branch.** `git worktree list` names the branch
   each one holds. Use it as it is; it is already what §5 needs, and a second
   one would only split the state.
2. **A new worktree** — `git worktree add <path> <branch>`, or
   `git worktree add <path> --track origin/<branch>` where the branch is only
   on the remote. This is the usual answer. It works on a dirty tree and
   touches nothing anyone else is using, so **a dirty tree on its own never
   blocks a pr-only run** — it only rules out rung 3.
3. **A checkout in place** — `git checkout <branch>`, and **only when
   `git status --porcelain` is empty.** On a dirty tree it either refuses or
   drags uncommitted work onto somebody else's branch, and that work is not
   yours to move.
4. **None of them worked** — the add failed, or the PR's head is on a fork you
   cannot push to. **Do not clear the way for rung 3**: `stash`, `checkout -f`
   and `clean` all destroy work the user never offered you. Run the pass in
   the comment-only mode `fallback/fix-pr.md` §2 describes — read, reply,
   rerun CI, push nothing — and say in the report that a worktree is what is
   missing and which command would make one.

## `pending-auto-merge` — the status the flag changes

The PR is merge-ready and something the repo owns is going to land it.
Whether that is your business depends on what the user asked for:

- **`--auto-merge` given** → **keep looping** until a pass reports `merged`.
  The user asked you to see it land, and ending on `pending-auto-merge` would
  report a merge that has not happened — and hide an auto-merge that never
  fired. If it has not landed after **20 minutes** of this status, stop and
  report `needs-input`: an armed auto-merge that has not fired is a problem no
  further polling will surface.
- **`--auto-merge` not given** → **stop, and be precise about why.** Phase 3
  is done; there is nothing left to fix. The PR is going to land on its own
  and you are not waiting for it. Do not describe this as a hold — you are not
  enforcing one, and it will merge whether or not you are watching:

  > #4812 is merge-ready and the repo's `auto-merge` label is landing it. Not
  > waiting for it, since you did not pass `--auto-merge` — it will merge
  > without me. `/autopilot --status` if you want to check.

`needs-merge` reads the flag too, below. The difference is who would do the
merging: here something already will, and the flag only decides whether you
wait for it; under `needs-merge` nothing will, and the flag decides whether
*you* do.

## `needs-merge` — the status nothing else will clear

Nothing is left to fix and nothing in the repo will land the PR. This is how
most runs end, so both flag states are spelled out here rather than one being
read as the exception:

- **`--auto-merge` not given** → **stop and hand it back.** Phase 3 is done
  and the PR is not, and the report has to carry that difference:

  > #4812 is merge-ready — CI green, every thread resolved, approved on the
  > current head. Nothing will land it on its own. Merge when you are happy:
  > `gh pr merge 4812 <the repo's strategy>`

  Fill the strategy in from *Reading the repo's merge strategy* below, which
  is not an `--auto-merge` step. A command the user has to go and complete
  themselves is one they have to look the answer up for, and a guessed
  strategy is worse than a missing one.
- **`--auto-merge` given** → **merge it yourself**, under *Merging it
  yourself* below, with the strategy read the same way. This is the case the
  flag exists for: nothing owns the merge, so either you do it or nobody
  does.

A run that hands a merge-ready PR back — from here or from
`pending-auto-merge` without the flag — ends `phase: handed-back`, not
`stopped` and not `done`. `ledger.md` says what each means to a later
`--resume`.

## Waiting between passes

Honour the interval the pass suggested — it saw the state and you did not —
and clamp it to **60s minimum, 10 minutes maximum**. Below a minute you are
paying a full pass to learn nothing has changed; above ten you are asleep at
the wheel. Where the editor offers an event-driven wait on CI, prefer it over
a clock; polling is the fallback, not the design.

## When phase 3 stops early

| Stop | Why |
|---|---|
| **The cap** — `--max-pr` **acting** passes (default **8**) | Only passes that changed something count. A PR can poll twenty times through a flaky CI cycle and be perfectly healthy; a PR *acted on* eight times is one nobody is converging on. |
| **A finding came back** after a fix, or the same check fails a third time on the same cause | Same reasoning as §4, and `fingerprints.md` draws the line. A *flaky* check failing again is not this — a different cause each time is CI being CI, and the resolved skill owns that judgement. |
| **A never-guess comment**, by the §4 list | A reviewer raising an auth question on a PR is not a thing to answer by guessing. |
| **A human review thread you cannot settle** | Replying to a person on their own review, on their behalf, is not yours to do. |
| **No push rights**, or the branch is not the authenticated user's | Capability is not consent. Report what you would have done. |

## Reading the repo's merge strategy

Both `needs-merge` branches need it — the default path prints it in the
report, `--auto-merge` runs it — so it lives here rather than under either
one. **Read it off the repo; do not copy the `--squash` in this repo's
examples, which says that only because an example has to say something.** Take
the repo's default and corroborate it against the history on the base branch:

```bash
gh repo view --json viewerDefaultMergeMethod -q .viewerDefaultMergeMethod
git log --oneline --merges origin/<base> | head -5   # empty => linear; don't add the first merge commit
```

A linear base branch and a `--merge` default disagree; prefer the history,
because that is what the repo's humans have actually been doing.

## Merging it yourself

Only under `--auto-merge`, and only when nothing in the repo owns the merge —
that is `needs-merge`, and it is not `pending-auto-merge`. Where the repo has
its own machinery — a label a bot acts on, GitHub's native auto-merge — **let
it work**. Two mechanisms racing on one PR is how a PR merges early or merges
twice.

Merge with the strategy you read above, and never with one you assumed.

**This merge is autopilot's own action, not a fix-pr pass, so it does not
increment `pr_passes`.** The counter measures how many times something had to
be *fixed* before the PR was ready; landing one that was already ready is not
that, and counting it would spend budget on success.

After the merge command, read the PR's state back before calling it merged —
a repo with a merge queue accepts the command and lands the PR later. Once it
reads `MERGED`, finish with the cleanup in `SKILL.md` §7, *Once it has
merged*; the same goes for a pass that reports `merged` on its own.

## What you never do, flag or no flag

Never mark a draft ready, never remove a hold label, never resolve a human's
thread to clear the path. Those are the user's. A run that clears its own
blockers is not reporting a merge-ready PR, it is manufacturing one.
