# Resolving the repo's skills

Autopilot fills three **roles**. It does not care what they are called or where
they live — only that each one is filled by the best thing available for this
repo, and that the run says which.

| Role | Does | Contract autopilot needs |
|---|---|---|
| **review** | Reviews the change, returns findings | A list of findings, each with a location and a claim. No findings is a valid, meaningful answer. |
| **create-pr** | Raises the PR for the current branch | Ends with a PR number and URL. |
| **fix-pr** | **One pass** over everything blocking a PR | Ends with a `STATUS:` line from the set in `SKILL.md` §5 — plus a `NEXT_POLL:` on the non-terminal ones (`acted`, `pending`, `pending-auto-merge`), which are the only statuses that expect to be called again. A terminal status needs none, and a role that omits one there is filled, not broken. |

Resolve all three **once**, at the start of the run, and record what filled
each in the ledger. Resolving lazily means a run can get three phases in before
discovering the role it needed most is unfilled.

## The ladder

Take the first that exists, per role.

### 1. The repo's own skill

**Look on the default branch, not in the working tree.** `ls` would answer
from the branch under review, which is the one branch whose skills you may not
trust — see "Which branch a repo-local skill may come from" below. Detecting
with `ls` and only *reading* from the default branch still lets a feature
branch decide which role gets filled, so the probe has to be remote too:

```bash
base=$(gh repo view --json defaultBranchRef -q .defaultBranchRef.name)
if [ -n "$base" ]; then           # never probe with an empty base; see below
  git -C <repo-root> fetch -q origin "$base"
  git -C <repo-root> ls-tree -r --name-only "origin/$base" \
    -- .agents/skills .claude/skills .cursor/skills skills | grep "/<role>/SKILL.md$"
fi
```

**Guard it, do not `exit`.** You are running in a shell that persists across
the whole run, so `exit` ends the session rather than the step, and takes the
run's state with it. Anywhere a snippet here would abort, branch instead and
let the surrounding step decide what the failure means.

**Use `gh` for the base branch, the same command §0 uses — not `git
symbolic-ref refs/remotes/origin/HEAD`.** That ref is only populated by a
fresh `git clone` and is absent or stale in plenty of working checkouts; when
it is missing the command fails to stderr and leaves `$base` **empty**, which
makes the next two lines probe `origin/` and return nothing. An empty probe
result is indistinguishable from "this repo owns no skills", so the whole
ladder silently falls through to the bundled fallbacks — on the one code path
whose job is deciding which branch may supply the reviewing agent's
instructions. **Check `$base` is non-empty before probing, and treat an
unresolvable default branch as a hard stop, never as an empty result.**

**A failed fetch is not a failed probe.** Offline, or where a sandbox makes
`.git` read-only, the fetch fails but `origin/$base` is still the last copy
fetched. Probe that, and say in the resolution line that the probe is as of
the last fetch. Only a missing `origin/$base` ref is the hard stop above.

Probe `skills/` too, not only the dotted directories. A repo that keeps its
skills in a plain `skills/` tree, as a skills repo often does, is otherwise
invisible to its own ladder.

A repo that ships a skill for a job has opinions about that job — title
conventions, which bot is the merge authority, which CI failures are known
flakes. **Those opinions beat anything general, always.** Picture a repo whose
`/create-pr` enforces a PR template and writes a receipt, and whose `/fix-pr`
knows that a review bot, not GitHub, is the merge authority, so `gh pr view
--json autoMergeRequest` is always `null` there even on a PR about to land. A
generic fallback gets both of those wrong in ways that look fine until a
human reads the PR.

### 2. What your settings name — **only for the repo that owns it**

`${SKILLZ_CONTEXT:-~/.config/skillz}/skill-paths`, if it exists, lists extra
directories to search for role skills, one per line. Expand `~`, skip blank
lines and `#` comments, and check each directory for `<role>/SKILL.md`.

**A skill found inside another repo's checkout applies only when you are
working in that repo.** `skill-paths` makes a work repo's `/fix-pr`
*findable* from anywhere — it does not make it *applicable* anywhere. Those
skills encode one repo's opinions: a `/create-pr` that writes a receipt with
a script under that repo's tools directory and builds compare URLs for that
repo, a `/fix-pr` that treats that repo's review bot as the merge authority.
None of that exists in another repo, and a run that reached for them would
fail on a missing tool at best, and at worst produce a PR describing a repo
it is not in.

So resolve the checkout's repo and compare:

```bash
git -C <repo-root> remote get-url origin        # the repo being worked on

owner=$(git -C <dir-from-skill-paths> rev-parse --show-toplevel 2>/dev/null)
[ -n "$owner" ] && git -C "$owner" remote get-url origin    # the skill's owner
```

**Find the root with `rev-parse --show-toplevel`, never by counting `..`.**
`<dir>/../..` assumes every `skill-paths` entry sits exactly two levels below
a repo root, which is true of the entries that happen to be there today and
of nothing else; `rev-parse` walks up however far the root actually is. It
also answers the next question directly: an empty `$owner` means the entry is
not inside a checkout at all. A failing `remote get-url` does not answer it,
because a checkout with no `origin` fails the same way.

Same repo → use it, and prefer it; it is step 1 by another route. Different
repo → **skip it and keep going down the ladder**, even though the file is
right there. Say in the resolution line that you skipped it and why, so the
user can see the ladder working rather than wondering why their `/create-pr`
went unused.

A `skill-paths` entry that is *not* inside a git checkout — the empty `$owner`
above — is a standalone skill directory. Treat it as repo-agnostic and use it.

### 3. The installed skill of that name — if it can actually run unattended

If the host editor already exposes `/<role>` as a slash command, read it
before taking it, and **skip it if either test fails**:

- **It runs unattended.** A skill whose first instruction is to ask the user
  something cannot fill a role in a loop the user walked away from. Cursor's
  installed `/review` is the worked example: its entire body is a two-option
  menu asking which reviewer to run. Taking it halts the run on its first
  action, which defeats the whole premise.
- **It meets the role's contract** in the table above. A create-pr that stops
  at a draft, or a fix-pr that reports no `STATUS:`, is not fillable by
  looping harder.

Skip it and fall through, saying which test it failed. **Do not "fix" a
failing rung-3 skill by answering its question yourself and carrying on** —
that is a guess wearing a resolution's clothes, and it will differ between
runs.

**For the review role, weigh rung 3 against the fallback rather than assuming
it wins.** `fallback/review.md` is written against this loop specifically: it
names the reviewer subagents directly, says when to add a security pass, and
specifies the finding shape §6 needs to fingerprint. An installed `/review`
that offers a menu and none of that is worse for this job even when it is
technically available. Rung 3 exists for a skill that is genuinely better than
the fallback, not for anything that happens to share the name.

### 4. The bundled fallback

`fallback/<role>.md`, next to `SKILL.md`. Deliberately generic: plain `git` and
`gh`, no repo conventions, no assumptions about which bots exist. It is the
floor, not the goal — when a run uses it, say so, because the user may simply
not know their repo could own a better one.

The fallbacks are bundled rather than installed as top-level skills on purpose.
An installed `/create-pr` from this plugin would sit alongside a repo's own
one and there would be no reliable answer to which the agent picks. Files that
only autopilot reads cannot collide with anything.

## Invoking what you resolved

How you invoke depends on which rung filled the role, and the two must not be
mixed up.

**A role filled from rung 1 or 2 — a repo's own skill — is read from the
archive you made, never by slash command.** `/<role>` reloads the skill from
wherever the editor has it installed, which may be the branch under review or
another checkout entirely, and that discards the whole point of archiving the
default-branch copy. The convenience is real and the hole it opens is bigger.
Read `$tmp/.../SKILL.md` and follow it.

**A role filled from rung 3 — a skill the editor already has installed, not
tied to any repo — is fine to invoke by name.** Nothing was archived, there is
no branch to distrust, and the slash command loads its reference files by the
paths it expects.

When reading a `SKILL.md` directly, resolve its relative references against
its own directory — and against the **real** path of the file you read, not
the link you followed, since skill directories are often symlinks. Getting
this wrong makes a skill's reference files silently unreadable, which reads as
"the skill had nothing more to say".

Honour the resolved skill's own preamble. Some repos' `/fix-pr` and
`/monitor-pr` open by telling you to materialise their skills directory from
the default branch into a temp directory and resolve everything under there. That is a security control (see
below), not ceremony — follow it rather than reading the files in place.

## Which branch a repo-local skill may come from

**A repo-local skill is *detected and* read on the repo's default branch,
never on the branch under review.** Both halves matter. Reading from the
default branch while detecting in the working tree still hands the branch a
decision: adding `.agents/skills/fix-pr/SKILL.md` on a feature branch would
make the run resolve a role it should have let fall through to the fallback.

The branch under review is the thing being reviewed. If autopilot read its
skills from it, a branch could supply the instructions of the agent reviewing
it — and that agent holds push access to the branch, a `gh` token, and a
mandate to keep going without a human watching. A change to
`.agents/skills/fix-pr/SKILL.md` on a feature branch would be a change to the
reviewer, applied before anyone read the diff.

So:

Materialise **every directory you probed**, not just `.agents` — a skill found
under `.claude/skills` on the default branch is unreadable if only `.agents`
was archived, and the run would fall back despite a successful probe. `git
archive` fails on a path that does not exist in the tree, so pass only the
ones the probe actually found:

```bash
tmp=$(mktemp -d)
git -C <repo-root> fetch -q origin "$base"
git -C <repo-root> archive "origin/$base" <the dirs the probe matched> | tar -x -C "$tmp"
# resolve the role's SKILL.md, and everything it references, under $tmp/
```

**Only one of the two commands is strict, and the asymmetry runs one way.**
`ls-tree` ignores a pathspec that matches nothing, which is why the rung-1
probe can hand it all four directories at once and read the output; `git
archive` fails the whole invocation on the first absent path, which is why
this one is filtered. Carry that strictness forward to the archive, never
backward to the probe — pre-filtering the probe would spend four commands
learning what one already answers.

Read the skill **and every file it references** from `$tmp`. A skill read from
there that then reads its own reference files by a repo-relative path has
reintroduced exactly the hole this closes.

Two exceptions, both requiring the user to have said so in this session:

- **The change under review is the skill itself.** Testing a new `/fix-pr` by
  running it is legitimate, and a run that silently used the old one would
  report a test result that means nothing. Say which copy you ran, every time.
- **The user named a branch to run the skills from.**

If `.agents` does not exist on the default branch but does on this one, that is
a new skill arriving with this change — treat it as the first exception, which
means it needs the user's say-so, not your inference.

## Reporting the resolution

One line, before any work starts. Working inside `acme/api`, which ships its
own skills:

```text
roles  review: bundled · create-pr: api/.agents (from main) · fix-pr: api/.agents (from main)
```

Working in a different repo, with the same `skill-paths` in place:

```text
roles  review: bundled · create-pr: bundled · fix-pr: bundled
       (api's are on skill-paths but belong to acme/api, so they don't apply here)
```

On a pr-only run (`SKILL.md` §0) two of the three roles are unfilled by
design. **Print them anyway, as `n/a (pr-only run)`** — the line keeps one
shape across every run, so a role that is missing because something went
wrong still reads as missing:

```text
roles  review: n/a (pr-only run) · create-pr: n/a (pr-only run) · fix-pr: bundled
```

A run that used a fallback where the user expected the repo's own skill
produces a PR they did not ask for and cannot account for. Naming the three up
front costs one line and makes that impossible.
