# The ledger, and the flags that read it

Read this when you first write the ledger, or when `--resume`, `--abort` or
`--status` was passed. `SKILL.md` §8 carries the path and the slug rule, which
are the parts you need before you get here.

## The file

```md
---
repo: acme/widgets
branch: me/retry-budget
worktree: /home/me/code/widgets
base: main
phase: carry            # ground | review | create | carry | handed-back | stopped | done
pr: 42
pr_url: https://github.com/acme/widgets/pull/42
auto_merge: false
roles:
  review: bundled fallback
  create-pr: widgets/.agents/skills/create-pr (from origin/main)
  fix-pr: bundled fallback
review_passes: 2        # or `skipped` under --no-review, or `n/a (pr-only run)` — never 0 for either
stalled_passes: 0       # consecutive passes with no net drop in open findings; stop at 2
pr_passes: 1            # acting passes only; a poll that found nothing to do is not one
started: 2026-09-21T14:40:00-07:00
stopped_reason: ""      # set when a cap or rule trips; the resume reads it
cleanup: ""             # after a merge: what /wrap removed and kept, or why it did not run
---

## Findings

| # | fingerprint | state | pass | note |
|---|---|---|---|---|
| 1 | src/retry.ts:nextDelay:cap not applied after reset | fixed | 1 | |
| 2 | install.sh:link_into:symlink clobbers real dir | dismissed | 1 | already moved aside, not clobbered |
```

`roles` records what filled each role and, where a rung was skipped, why — a
run that used a fallback when the user expected the repo's own skill is one
they cannot account for later. On a pr-only run two of them read
`n/a (pr-only run)`, and so does `review_passes`: that path has no review
phase, so `0` would hand a later `--resume` a budget it should not have and
`skipped` would blame a flag nobody passed.

**Rewrite it at the end of every pass, not at the end of the run.** A run that
crashes mid-phase should be resumable from the ledger alone, and a ledger
written only on success records nothing about the runs that needed it.

**Write it with the Write tool, not shell redirection**, wherever the editor
sandboxes shell writes outside the project: the ledger lives outside every
repo, so a sandboxed `cat > …` fails on exactly this file.

## How a run ends

`phase` is where the next run picks up, so the three ways of being over have
to be told apart:

- **`handed-back`** — the PR is merge-ready and the user has it. Nothing
  tripped and nothing is wrong; without `--auto-merge` there is simply
  nothing left for autopilot to do, which is neither a stop nor a finish.
  **A `--resume` on this does not restart the carry loop.** It reads the PR
  once and reports; only a PR that has moved since — a new finding, a check
  gone red, a commit that is not yours — goes back to `phase: carry`.
  Resuming into a loop over a PR that needs nothing spends a budget to
  confirm it.
- **`stopped`** — a cap or a stop rule tripped, or `--abort` was passed.
  `stopped_reason` says which, and `--resume` reads it before doing anything.
- **`done`** — it merged. Nothing resumes. `cleanup` says what `/wrap`
  removed, or why it did not run (`SKILL.md` §7, *Once it has merged*).

## `--resume`

Read the ledger for this branch, report in one line where it stopped and why,
and carry on from `phase` — except `handed-back`, which is the one phase a
resume reads rather than continues, above.

**The pass counts carry over.** A resume that resets them removes the cap,
which is the whole safety property — and a stop is nearly always a signal
about the change rather than about the budget, so a fresh budget just buys
more passes at the same wall. If the human says they fixed the thing that
stopped it, you may grant one extra pass, but **say that you did** and record
it, so the next resume can see the budget was already stretched once.

## `--abort`

Mark the ledger `phase: stopped`, report what state the branch and PR are
actually in, and stop. Change nothing else. Abort closes a run out; it does
not undo the run's work, and a user who wanted the commits gone will say so.

## `--status`

Read the ledger and report. Touch nothing. Safe at any time, including while
another run is going — which is the point of it.

## No ledger for this branch

`--resume` and `--status` say so and stop. **Do not start a fresh run off the
back of a resume the user thought was continuing something**; they asked to
pick something up, and silently beginning a new one spends a full budget on a
premise they did not agree to.
