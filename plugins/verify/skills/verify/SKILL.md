---
name: verify
description: "Check the current change once, the way an engineer double-checks before submitting, and report how well it was verified, ending with a `VERIFIED: yes | partial | no` line. Runs the strongest check there is, adds a test only when the change calls for one, never fixes what it finds. Use when the user says /verify:verify, \"verify this\", \"double-check my change\", \"did I break anything\" or \"is this ready to submit\", or when another skill needs a verdict on a change before it goes out."
argument-hint: "[<path> | <commit range> | <PR number>]"
---

# Verify

A one-shot check of a change, right now. It reports what it checked and how
far that goes. It does not fix the change, commit or push. It never
modifies the working tree's existing files, the index, the stash or the
checked-out branch, not even for a moment: no stash, checkout, reset, revert
or restore. The only files it writes are a new test it can justify (step 2)
and throwaway files in a temp directory outside the repo.

## 1. Find the target

- **No argument:** the uncommitted work (`git status`, `git diff HEAD`, and
  untracked files). If the tree is clean, the branch's diff against the
  default branch (`git symbolic-ref refs/remotes/origin/HEAD`, else `main` or
  `master`): `git diff <base>...HEAD`. If that is empty too, say there is
  nothing to verify and end with `VERIFIED: no`.
- **A path:** the change to that file or folder, as above; with no change
  there, the file as it stands, judged by the checks that cover it.
- **A commit range** (`a..b`): `git diff a..b`; one sha: `git show <sha>`.
  Run checks against it only if it ends at the current HEAD. Otherwise read
  it, and say tests were not run (verdict at most `partial`).
- **A PR number:** `gh pr diff <n>` and `gh pr view <n>`. Run checks against
  it only if it is the branch checked out; never switch branches. Otherwise
  read it, and say tests were not run.

If git cannot show the change (not a repository, or git itself fails), say so
in the report and check what the request names, or the project's tests as
they stand.

Read the whole change before checking anything. Note `git status` now; at
the end it should differ only by any test file you added.

## 2. Check it

Use the strongest check there is, in this order:

1. **An existing test that covers the change.** Find it (tests that import or
   name the changed code), run it with the repo's own command (`npm test`, a
   single test file, `pytest path`, `go test ./pkg`). Run the wider suite too
   when it is cheap.
2. **A new test kept in the repo**, in a new file, only for new behaviour or
   a bug fix that no test covers. Never edit an existing test file, never add
   tests just to have them, and never build a test
   harness or install a test framework the repo does not have. Run it with
   the change in place, and report it as added and passing (or failing), not
   seen failing without the change.
3. **A throwaway check** when the check's nature or missing infrastructure
   calls for it: a one-off script, a `node -e`, a `curl` against a running
   server. Put files for it in a temp directory outside the repo.
4. **Reading the change back** (its diff, or the file when git cannot show
   it), line by line, against what it is meant to do. Say that you read it
   back. This is the weakest check; say when it is the only one.

**A check counts only if it exercises what the change altered.** A passing
test or command that never touches the changed lines says nothing about the
change. A text-only change (docs, comments, copy) has no behaviour to run:
read it back, and the verdict is `partial`.

**Frontend changes** get a browser check when you have browser tools (Chrome
DevTools MCP, Claude in Chrome, browser-use or similar): load the page,
exercise the change, read the console. If one tool fails, try another before
giving up. With none, say so.

**A check fails:** report it with the failing line and what it means. Do not
fix the change, edit its tests to pass, or retry until it passes.

**A problem that was already there** and is unrelated to the change (a
failing test, a lint warning, a broken build): one line in the report. Do not
fix it, and it does not count against the change. When unsure whether it was
there before, run the check on a copy of the code before the change,
exported to a temp directory (`git archive <commit before it> | tar -x -C <tmp>`), if that
is cheap, else say so.

## 3. Report

Short. Every claim carries one label: **measured** (you ran or read something
that shows it), **inferred** (reasoned from what you saw) or **guess** (not
checked).

```
Target: <what was verified, e.g. uncommitted changes to src/money.js>

Checked:
- <what>: <how, one line> (measured | inferred | guess)

Not verified:
- <what>: <why>

Pre-existing:
- <problem, one line>

Added: <test file>: passing | failing, not seen failing without the change

VERIFIED: yes | partial | no
```

Print it as plain text, not inside a code fence, with nothing before it.
Omit a section that is empty. The last line is `VERIFIED:` on its own, with
nothing after it (no offer, no follow-up), so other skills can route on it:

- **yes**: the change's behaviour was exercised by a check that passed.
- **partial**: only weaker checks were possible (reading the change back alone, a
  throwaway check of part of it), or only part of the change was exercised.
- **no**: a check of the target failed (this wins over any check that
  passed), or there was nothing to check at all.

A pre-existing problem alone does not make the verdict `no`.
