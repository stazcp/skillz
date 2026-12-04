# Fallback: review

Used when the repo owns no review skill and no `skill-paths` entry fills it. Reviews
the change on the current branch and returns findings.

**Prefer a real reviewer over reading the diff yourself.** A model reviewing
its own work in the same session is the weakest reviewer available — it
already believes the change is correct, and it will confirm that. Take the
first of these that the host editor actually offers:

1. **A dedicated reviewer the editor ships**:
   - **Claude Code** — `/code-review` reviews the current diff in its own
     reviewer subagents; run it on the branch (no `--comment`, no `--fix`:
     autopilot posts nothing and makes the fixes itself, so it can
     fingerprint them). Add `/security-review` when the change touches
     authentication, secrets, input parsing, permissions, or anything
     network-facing.
   - **Cursor** — exposes `bugbot` and `security-review`, via
     `/review-bugbot` and `/review-security`. Launch one `bugbot` subagent
     with `description: "Bugbot"` and `Diff: branch changes`; it computes the
     diff from the repo path itself, so do not compute one for it. Add
     `security-review` on the same triggers as above.
2. **A fresh general-purpose subagent**, given the diff and the instruction to
   find problems rather than to summarise. A separate context is most of the
   value here; the rest is asking for findings, not for an assessment.
3. **Reading it yourself**, last. If it comes to this, say so in the report —
   "no independent reviewer available" changes how much a clean pass is worth,
   and the user should get to weigh that.

## What to review

The branch's whole change, not the last commit:

```bash
base=$(gh repo view --json defaultBranchRef -q .defaultBranchRef.name)
git fetch -q origin "$base"
git diff "origin/$base"...HEAD          # committed
git diff; git diff --cached             # and anything still uncommitted
```

Uncommitted work counts. Autopilot runs this phase before committing on
purpose — a finding is cheaper to fix before it is in the history.

**Read the pre-change side of anything substantial** (`git show
origin/$base:<path>`). Judging whether a change is correct needs to know what
it replaced, and after a long editing session your recollection of the
original is unreliable — for code you did not write this session you never had
it at all.

## What counts as a finding

Something a competent reviewer would ask to be changed before merge:

- It is wrong — a bug, a broken edge case, an error path that cannot work.
- It is unsafe — injection, an auth or permission gap, a secret in the diff,
  an unchecked input crossing a trust boundary.
- It loses data, or migrates it without a way back.
- It contradicts the codebase around it — a convention, an invariant stated
  elsewhere, a helper that already exists.
- It cannot be tested, or it breaks something that was tested.

**Style is not a finding** unless the repo enforces it mechanically, in which
case the linter reports it and you fix that. Neither is a preference you
happen to hold, nor a refactor the change did not ask for. Padding the list
costs a review pass — and with a cap of three, a pass spent on taste is a
third of the budget.

## Reporting

Return findings, each with a location and a one-line claim, ordered by
severity. Autopilot fingerprints them, so anchor each to its **enclosing
function or heading** rather than a line number that moves.

```text
high  · server/auth.py:validate_token  · token expiry is checked after the DB lookup, so an expired token still costs a query
med   · skills/autopilot/SKILL.md:§8   · the ledger path is stated twice and the two disagree
```

**"No findings" is a complete answer.** Return it plainly. Manufacturing a
finding because a clean review feels like a review that did not happen is how
this loop eats its budget.
