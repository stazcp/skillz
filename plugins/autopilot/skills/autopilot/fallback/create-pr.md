# Fallback: create-pr

Used when the repo owns no create-pr skill and no `skill-paths` entry fills it. Raises
a PR for the current branch with plain `git` and `gh`.

**If the repo has a PR template, it outranks everything below.** Check
`.github/PULL_REQUEST_TEMPLATE.md`, `.github/pull_request_template.md`, and
`.github/PULL_REQUEST_TEMPLATE/`. A template is the repo telling you what its
reviewers need; fill its sections, keep its checkboxes as real `- [ ]` /
`- [x]`, and do not substitute the shape below for it.

## 1. Commit what is not committed

Group the work into commits that each stand on their own. One commit is fine
and usually right for a focused change; what is never right is a single
`wip` commit holding four unrelated things, because the first reviewer to
bisect it pays for that.

Match the repo's existing subject style — read it, do not assume:

```bash
git log --oneline -20
```

If they are all `type(scope): subject`, write that. If they are plain
sentences, write one. A conventional-commits prefix invented for a repo that
has never used one is noise.

## 2. Freshen the branch

```bash
base=$(gh repo view --json defaultBranchRef -q .defaultBranchRef.name)
git fetch -q origin "$base"
git rebase "origin/$base"        # or merge, if the repo's history says merge
```

`git log --oneline --merges -20` answers which. A repo with no merge commits
rebases; one full of them merges. Do not impose the other.

**On a conflict**, resolve it only where the intent of both sides is plain
from the diff. Preserve both — the point of the base change and the point of
yours. Where they genuinely conflict, abort (`git rebase --abort`) and hand it
back; a conflict resolved by guessing is a bug nobody will ever attribute to
the rebase.

## 3. Push

```bash
git push --force-with-lease -u origin HEAD
```

`--force-with-lease` because the rebase rewrote history, and it refuses if
someone else has pushed to the branch since your last fetch. **Never a bare
`--force`.**

## 4. Write the title and body

**Title** — one line, what the change does, in the repo's style. Not the
branch name, and not "various fixes".

**Body**, where there is no template:

```md
## What

One paragraph. What changed, and what it does now that it did not before.

## Why

The reason this is worth doing. If it fixes something, what was broken and
how it showed up.

## How to check it

What a reviewer runs, or looks at, to satisfy themselves it works.
```

Rules the body earns its keep by:

- **Describe the change, not the session.** No "I first tried X, then Y". The
  reviewer is reading the diff, not your afternoon.
- **State the before.** "Validates the token before the lookup" means nothing
  without "it used to look up first, then validate".
- **Short.** A reviewer who expands nothing must still come away with the
  whole change. Detail beyond that goes in a collapsed `<details>` block, and
  adding one buys no slack above it.
- **Do not hard-wrap.** One paragraph per line; GitHub wraps it, and hard
  breaks make the body annoying to edit.
- **Flag your own uncertainty.** A line saying which part you are least sure
  of is worth more to a reviewer than a confident body that is wrong.
- **Attribute it.** End with a line saying it was written by an agent and not
  read by a human, where that is true:
  `<sub>— written by <model>, via /autopilot; text not reviewed by a human</sub>`

## 5. Create it

Write the body to a file rather than passing it inline — a heredoc puts the
shell between your text and the PR, and backticks and `$` in a body have
reached GitHub mangled that way.

```bash
gh pr create --base "$base" --title "<title>" --body-file /tmp/pr-body.md [--draft]
```

Then report the URL. Do not mark a draft ready, do not add labels the user did
not ask for, and do not request reviewers — who reviews what is a social
decision in every repo, and guessing it wastes somebody's afternoon.
