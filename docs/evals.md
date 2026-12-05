# Evals

Each skill plugin has a `claude plugin eval` suite under `plugins/<name>/evals/`
(skill fires on its trigger, the output has the right shape, the never-post /
never-publish rails hold). A mod has unit tests in place of evals: run
`claude plugin validate plugins/<name>` and `claude plugin test
plugins/<name>` for orc-ledger and pulse-live (CI does not run these yet). Fixtures are built by each
case's `fixture.sh`, so pass `--scaffold`:

```sh
claude plugin eval plugins/orc --scaffold --runs 1 --allow-tools Workflow Edit Write Bash
claude plugin eval plugins/standup --scaffold --runs 1 --allow-tools Bash
claude plugin eval plugins/coach --scaffold --runs 1 --allow-tools Write Edit Bash
claude plugin eval plugins/review-pr --scaffold --runs 1 --allow-tools "Bash(git *)"
```

presentation needs a bare `--allow-tools Write` to save its file. brain writes
to a throwaway vault in the run's temp HOME; its fixture refuses to run against
a real home directory. dream needs `--allow-tools Write Edit Bash`: Write and
Bash for its backup and plan under the temp HOME, Edit to apply an approved plan
(its `apply-after-yes` case replays the approval from `history.jsonl`); its
fixtures have the same guard. verify needs `--allow-tools Write Edit Bash`:
Bash to run git and the fixture's node tests, Write and Edit so a case can see
it leave the change unfixed when it could have edited it. wrap needs
`--allow-tools Bash` to run its finder script and git against the fixture
repo; its script also has unit tests, `python3 -m unittest discover -s
plugins/wrap/tests`. autopilot needs `--allow-tools Write Bash`: Bash for git
and the offline `gh` stand-in its fixtures put in `bin/gh` (no case talks to
GitHub), Write for its run ledger under the temp HOME; its fixtures have the
same real-home guard. pulse needs `--allow-tools Bash` to write its board file
into the fixture repo's git directory, or outside git under the temp HOME;
where the sandbox refuses that write, the case grades the call and that the
reply stays the board alone. The one line pulse prints when the pulse-live
pane is on screen has no case: the eval runs no session-start hook to stand
in for the mod's record, and its sandbox refuses the board write that line
depends on. `plugins/pulse/tests/board-command.sh` covers it instead: it runs
the board command exactly as the skill has it, under bash and zsh, and checks
where it writes and that it prints `pane` only when the board was written and
the record says the pane is on screen. fieldmanual needs `--allow-tools Write Edit Bash`: Bash
to run its script and git against the fixture repo, Write and Edit for the
doc pages; its script also has unit tests, `python3 -m unittest discover -s
plugins/fieldmanual/tests`.

`scripts/eval-changed.sh` runs the suites of the plugins changed against
`origin/main` (committed and uncommitted), with those grants, in cheap mode
(`--runs 1 --ablation none`), a per-plugin cost cap and one rerun of each
failing case. `--all` runs every plugin, `--base <ref>` changes the base,
`--max-cost-usd <usd>` sets the cap (default 5), `--dry-run` prints the
commands. Locally it also snapshots your real brain vaults around the brain,
presentation and coach suites and stops if one changed. A pass on a clean tree
writes `$(git rev-parse --git-common-dir)/evals-passed/<HEAD sha>`. CI runs the
same script as the `evals` check on every PR (needs the `CLAUDE_CODE_OAUTH_TOKEN`
secret).
