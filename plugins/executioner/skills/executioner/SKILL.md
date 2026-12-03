---
name: executioner
description: Take an issue or bug from "we know what's wrong" to a draft PR with CI green and all review feedback addressed, unattended, using subagents, and come back to the user only when a human is genuinely needed. Checks nobody else is already fixing it, cuts a branch and worktree, has a strong agent implement, test and verify it, then shepherds the PR through CI and review. A stuck agent escalates to a smarter one before the user hears about it. Never merges. Use when the user says /executioner, "executioner mode", "go fix it and only come back if you're blocked", "take this all the way to a PR", or hands over an issue number with "just get it done".
---

# Executioner

The user has decided the work should happen and doesn't want to babysit it.
Your job is to run it to a finished draft PR and keep them out of the loop,
except where only a human can unblock it. Every interruption you skip is the
point of the skill, but so is every irreversible action you don't take.

You orchestrate; subagents do the work. Keep the raw output (diffs, logs, CI
runs) in the workers and keep only conclusions in your own context, because
a run like this can go on for hours.

**Which agents.** The skill names two roles, not specific agents:

- **the worker**: a capable engineering agent for a clear goal. If the `orc`
  plugin is installed, that's `orc:tier-strong`. Otherwise use a
  general-purpose agent on a strong model.
- **the escalation**: the strongest agent you can dispatch. With `orc`,
  that's `orc:tier-max`. Otherwise use a general-purpose agent on the
  strongest model at high effort.

**Running without subagents.** If you can't spawn agents (for example,
you are already a subagent that an orchestrator handed this skill to), do
each step yourself, in order. Escalation then means stopping with
`STUCK:` and the report below, so whoever dispatched you can escalate.
Everything else (the checks, the guardrails, the done condition) still
applies.

## Inputs

`/executioner <issue-number | issue-url | short description>`. With a bare
description and no issue, file one first with the repo's issue skill, so the PR has something to close.

## 1. Make sure it's ours to fix (inline + one cheap check)

Before writing code, dispatch one read-only agent to answer: **is someone
already fixing this?** It checks open PRs that link the issue, open PRs by
the owner of the area (CODEOWNERS, or whoever the repo's docs name), their
diffs for the files a fix would touch, and any design doc or tracking issue
for a planned fix.
Ask for a verdict: FIXING / PLANNED / NOT COVERED, with evidence, plus
**which in-flight PRs touch files a fix would need**.

- FIXING or PLANNED: stop and tell the user who and where. Don't race a
  colleague.
- NOT COVERED: carry on, and steer the fix away from files in other people's
  open PRs where there's a choice. A fix that conflicts with an owner's
  in-flight work costs them a rebase.

Assign the issue to the user (`gh issue edit <n> --add-assignee @me`) and,
if it's on a Project with a Status field, set it to In Progress.

## 2. Branch and worktree (inline)

Work in a fresh worktree, never the user's main checkout: other sessions use
it, and switching its branch breaks them.

```bash
base=$(git -C <repo> symbolic-ref --short refs/remotes/origin/HEAD)   # e.g. origin/main
git -C <repo> fetch origin -q
git -C <repo> worktree add -b <branch-name> ../<repo>-<slug> "$base"
git -C ../<repo>-<slug> branch --unset-upstream   # so a bare push can't target the default branch
```

Follow the repo's branch-naming convention if it has one.

Name the branch well up front; renaming after a PR exists closes the PR.
`git worktree` needs to run unsandboxed. In a JS monorepo, the worktree has no
`node_modules`: the worker symlinks them from the primary worktree.

## 3. Implement, verify, ship (one strong agent)

Dispatch **one** worker (see "Which agents" above). Its brief carries
everything you know, because it's the only context it gets:

- **The worktree path and branch**, and that it must not touch the main
  checkout.
- **The bug or goal:** the symptom, the repro, and the cause with `file:line`
  evidence, each claim marked measured or inferred.
- **The fix direction and the files to avoid** (step 1's conflict list).
- **Verification:** run only the tests covering the changed code, add a
  regression test, lint changed files, and exercise the change in the
  running app if it can be reached without the user's credentials. If it
  can't, it says so rather than faking a runtime check.
- **Then shepherd it to a draft PR.** If a PR-shepherding skill is
  installed (such as `/autopilot`), run it. Otherwise the worker does the
  loop itself: open a draft PR with the repo's PR skill or template, then
  fix CI failures and address every piece of review feedback until the
  done condition holds.
- **Guardrails** (below).
- **The done condition** and the return contract (below).
- **The scope stop:** if it's bigger or different than briefed (another repo,
  another owner's files, a design decision the code can't settle, a gate that
  needs a human), stop and report `STUCK:` with what was tried and ruled out.

Run it in the background. While it runs, stay quiet: no progress pings,
unless the user asks.

### Guardrails for every agent in the run

- **The PR stays draft, and nothing merges it.** Never merge, and never
  turn on auto-merge by any route. Merging is the user's call.
- **Leave the author's own sections alone.** If the PR template reserves a
  part for the author's words (why the work is being done, say), leave it
  empty for the user to write.
- **No chat posts, DMs, or @-mentions** in PR comments. Replies to reviewer
  threads on the PR are fine; that's what resolving findings means.
- **Attribution:** follow the repo's rules for marking agent-written
  commits, PR bodies and comments, if it has any.
- **Never work around a permission denial**, a sandbox block on a credential,
  or a classifier refusal. That's a human gate: report it.

## 4. Escalate before you interrupt

When the worker returns `STUCK:` or comes back wrong, decide which kind of
stuck it is:

- **A human gate** (credentials, a permission or classifier denial, an
  approval, a product or design decision, a fix that needs another repo or
  another owner's files): go to the user now. A smarter agent can't fix
  any of these, and pretending otherwise burns time.
- **A hard problem** (an unexplained failure, a fix that doesn't hold, CI
  red for a reason it can't find, a reviewer finding it can't resolve):
  re-dispatch to the escalation agent with the original brief, everything the
  first agent tried and ruled out, and its `assumed cause:`. If two fixes
  rest on the same assumed cause and both fail the same check, have the
  next agent test that assumption before writing a third fix.
- **Still stuck after the escalation agent:** now go to the user.

When you do interrupt, bring what was tried, what was ruled out, the exact
blocker, and your best next step, so they can answer in one line.

## 5. Done

Done means all of these are true:

1. A **draft PR** exists that closes the issue.
2. **CI is green** on its head.
3. **Every piece of review feedback on the current head is addressed**:
   each thread resolved or answered.

Check these yourself with one `gh pr view` before reporting. Don't take
the worker's word for it.

### Report to the user

Lead with the PR link and one line on what it does. Then, briefly:
- the approach and why it was chosen over the alternative
- how it was verified, including whether it was run in the app, and if
  not, why not
- anything left for the user: the motivation placeholder, a runtime check
  only they can do, follow-ups
- one routing line: which agents ran, and any escalation

## Worker return contract

Ask every implementing worker for exactly this, under ~12 lines, no logs:

- PR URL, draft state, CI state, open review threads
- approach chosen + one line why
- files changed as `file:line`, one phrase each
- verification: tests named; runtime check done or not, and why
- `assumed cause:` one line (for bug fixes)
- anything left open; pre-existing problems noticed
- or `STUCK:` + what was tried and ruled out

## Things that went wrong before (and how to avoid them)

- **Driving the user's browser is fragile.** Computer-use can click by
  accessibility element, but typing needs the app in front, and with a
  full-screen terminal in its own Space, keystrokes land in the terminal.
  Pixel clicks get refused by the permission classifier. For a runtime check
  only a signed-in browser can do, ask the user to click and paste the
  result. It takes them two minutes, against twenty minutes of the agent
  fumbling.
- **Don't give customers or colleagues an unverified workaround.** If the
  run turns up a workaround, mark it unconfirmed until someone has seen it
  work.
- **Read the remote default branch, not the checkout.** The user's main
  worktree can be hundreds of commits behind.
