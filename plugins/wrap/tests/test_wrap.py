"""Tests for wrap.py against throwaway git repos and a fake `gh`.

    python3 -m unittest discover -s plugins/wrap/tests

Each test builds a bare "origin" and a clone in a temp dir. The clone's origin
URL looks like a GitHub one and is rewritten to the bare repo with
url.<path>.insteadOf, so git talks to the local repo while wrap.py asks the
fake gh about PRs. The fake gh answers from <tmp>/gh/<branch>.json.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPT = HERE.parent / "skills" / "wrap" / "scripts" / "wrap.py"
URL = "https://github.com/example-org/widgets.git"

FAKE_GH = """#!/bin/sh
head=""
while [ $# -gt 0 ]; do
  if [ "$1" = "--head" ]; then head="$2"; fi
  shift
done
if [ -n "$FAKE_GH_FAIL" ]; then echo "fake gh: offline" >&2; exit 1; fi
f="$FAKE_GH_DIR/$(printf %s "$head" | tr / _).json"
if [ -f "$f" ]; then cat "$f"; else echo "[]"; fi
"""


def sh(cwd, *args):
    p = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    if p.returncode != 0:
        raise AssertionError(f"{' '.join(args)} failed: {p.stderr}")
    return p.stdout.strip()


class WrapTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="wrap-test-")).resolve()
        self.addCleanup(subprocess.run, ["rm", "-rf", str(self.tmp)])
        self.env = dict(os.environ)
        self.env.update({
            "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid",
            "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid",
            "GIT_CONFIG_GLOBAL": str(self.tmp / "gitconfig"), "GIT_CONFIG_NOSYSTEM": "1",
            "FAKE_GH_DIR": str(self.tmp / "gh"), "WRAP_NOTES_DIR": str(self.tmp / "notes"),
        })
        self.env.pop("FAKE_GH_FAIL", None)
        bindir = self.tmp / "bin"
        bindir.mkdir()
        (bindir / "gh").write_text(FAKE_GH)
        (bindir / "gh").chmod(0o755)
        (self.tmp / "gh").mkdir()
        self.env["PATH"] = f"{bindir}{os.pathsep}{self.env['PATH']}"
        (self.tmp / "gitconfig").write_text(
            f'[init]\n\tdefaultBranch = main\n[url "{self.tmp / "origin.git"}"]\n\tinsteadOf = {URL}\n')
        self.bare = self.tmp / "origin.git"
        self.git(self.tmp, "init", "-q", "--bare", str(self.bare))
        self.repo = self.tmp / "widgets"
        self.git(self.tmp, "clone", "-q", URL, str(self.repo))
        self.commit(self.repo, "README.md", "hello\n", "init")
        self.git(self.repo, "push", "-q", "-u", "origin", "main")
        self.git(self.repo, "remote", "set-head", "origin", "main")

    # ---- helpers ----
    def git(self, cwd, *args):
        p = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, env=self.env)
        if p.returncode != 0:
            raise AssertionError(f"git {' '.join(args)} failed: {p.stderr}")
        return p.stdout.strip()

    def commit(self, cwd, name, body, msg):
        (Path(cwd) / name).write_text(body)
        self.git(cwd, "add", name)
        self.git(cwd, "commit", "-q", "-m", msg)
        return self.git(cwd, "rev-parse", "HEAD")

    def worktree(self, branch, base="origin/main"):
        path = self.tmp / f"widgets-wt-{branch.replace('/', '-')}"
        self.git(self.repo, "worktree", "add", "-q", "-b", branch, str(path), base)
        return path

    def pr(self, branch, number, state, head):
        (self.tmp / "gh" / f"{branch.replace('/', '_')}.json").write_text(json.dumps([{
            "number": number, "state": state, "url": f"https://example.invalid/pull/{number}",
            "headRefOid": head, "isCrossRepository": False, "updatedAt": "2026-01-01T00:00:00Z"}]))

    def squash_merge(self, branch, files):
        """Land the branch's change on origin/main as one new commit, like a squash merge."""
        self.git(self.repo, "checkout", "-q", "main")
        self.git(self.repo, "pull", "-q", "--ff-only")
        for name, body in files.items():
            (self.repo / name).write_text(body)
            self.git(self.repo, "add", name)
        self.git(self.repo, "commit", "-q", "-m", f"{branch} (squashed)")
        self.git(self.repo, "push", "-q", "origin", "main")

    def wrap(self, *args, cwd=None):
        p = subprocess.run([sys.executable, str(SCRIPT), *args], cwd=cwd or self.repo,
                           capture_output=True, text=True, env=self.env)
        return p

    def scan(self, *args, cwd=None):
        p = self.wrap("scan", "--json", "--all-rows", *args, cwd=cwd)
        self.assertEqual(p.returncode, 0, p.stderr)
        rows = json.loads(p.stdout)["repos"][0]["rows"]
        return {(r["branch"] or r["path"]): r for r in rows}

    def shipped_branch(self, branch, state="MERGED", delete_remote=True):
        """A worktree branch with one pushed commit, a PR in `state`, squash-landed when merged."""
        wt = self.worktree(branch)
        head = self.commit(wt, f"{branch.replace('/', '-')}.txt", "work\n", "work")
        self.git(wt, "push", "-q", "-u", "origin", branch)
        self.pr(branch, 7, state, head)
        if state == "MERGED":
            self.squash_merge(branch, {f"{branch.replace('/', '-')}.txt": "work\n"})
        if delete_remote:
            self.git(self.repo, "push", "-q", "origin", "--delete", branch)
        return wt, head

    # ---- tests ----
    def test_squash_merged_pr_is_removed_and_apply_removes_it(self):
        wt, _ = self.shipped_branch("feat/a")
        row = self.scan()["feat/a"]
        self.assertEqual(row["action"], "remove-worktree+branch")
        self.assertIn("PR #7 merged", row["reason"])
        self.assertEqual(row["pr"]["state"], "MERGED")
        p = self.wrap("apply")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertFalse(wt.exists())
        self.assertEqual(self.git(self.repo, "branch", "--list", "feat/a"), "")

    def test_scan_changes_nothing(self):
        wt, _ = self.shipped_branch("feat/a")
        before = self.git(self.repo, "for-each-ref", "refs/heads")
        self.scan()
        self.assertTrue(wt.exists())
        self.assertEqual(before, self.git(self.repo, "for-each-ref", "refs/heads"))

    def test_open_pr_is_kept(self):
        wt = self.worktree("feat/open")
        head = self.commit(wt, "o.txt", "o\n", "open")
        self.git(wt, "push", "-q", "-u", "origin", "feat/open")
        self.pr("feat/open", 8, "OPEN", head)
        self.git(self.repo, "push", "-q", "origin", "--delete", "feat/open")  # even with upstream gone
        row = self.scan()["feat/open"]
        self.assertEqual((row["action"], row["kind"]), ("keep", "safety"))
        self.assertIn("PR #8 is open", row["reason"])

    def test_dirty_worktree_is_kept_and_survives_apply(self):
        wt, _ = self.shipped_branch("feat/dirty")
        (wt / "scratch.txt").write_text("unsaved\n")
        row = self.scan()["feat/dirty"]
        self.assertEqual((row["action"], row["kind"]), ("keep", "safety"))
        self.assertIn("uncommitted or untracked", row["reason"])
        self.wrap("apply")
        self.assertTrue((wt / "scratch.txt").exists())
        self.assertNotEqual(self.git(self.repo, "branch", "--list", "feat/dirty"), "")

    def test_commits_after_pr_head_are_kept(self):
        wt, _ = self.shipped_branch("feat/more")
        self.commit(wt, "later.txt", "later\n", "after the merge")
        row = self.scan()["feat/more"]
        self.assertEqual((row["action"], row["kind"]), ("keep", "safety"))
        self.assertIn("commits after PR #7", row["reason"])

    def test_upstream_gone_with_unpushed_commits_is_kept(self):
        wt = self.worktree("feat/gone")
        self.commit(wt, "g.txt", "g\n", "pushed")
        self.git(wt, "push", "-q", "-u", "origin", "feat/gone")
        self.commit(wt, "g2.txt", "g2\n", "never pushed")
        self.git(self.repo, "push", "-q", "origin", "--delete", "feat/gone")
        row = self.scan()["feat/gone"]
        self.assertEqual((row["action"], row["kind"]), ("keep", "safety"))
        self.assertIn("not on any remote", row["reason"])

    def test_merged_by_merge_commit_without_pr_is_removed(self):
        wt = self.worktree("feat/merged")
        self.commit(wt, "m.txt", "m\n", "m")
        self.git(wt, "push", "-q", "-u", "origin", "feat/merged")
        self.git(self.repo, "merge", "-q", "--no-ff", "-m", "merge", "origin/feat/merged")
        self.git(self.repo, "push", "-q", "origin", "main")
        self.git(self.repo, "push", "-q", "origin", "--delete", "feat/merged")
        row = self.scan()["feat/merged"]
        self.assertEqual(row["action"], "remove-worktree+branch")
        self.assertIn("upstream branch is gone", row["reason"])

    def test_new_branch_with_no_commits_is_active(self):
        self.worktree("feat/new")
        row = self.scan()["feat/new"]
        self.assertEqual((row["action"], row["kind"]), ("keep", "active"))

    def test_bare_branch_with_no_commits_is_removed(self):
        self.git(self.repo, "branch", "--no-track", "scratch", "origin/main")
        row = self.scan()["scratch"]
        self.assertEqual(row["action"], "remove-branch")

    def test_closed_pr_with_remote_branch_gone_is_kept(self):
        self.shipped_branch("feat/abandoned", state="CLOSED")
        row = self.scan()["feat/abandoned"]
        self.assertEqual((row["action"], row["kind"]), ("keep", "safety"))
        self.assertIn("on no remote branch", row["reason"])

    def test_closed_pr_with_remote_branch_kept_is_removed(self):
        self.shipped_branch("feat/abandoned", state="CLOSED", delete_remote=False)
        row = self.scan()["feat/abandoned"]
        self.assertEqual(row["action"], "remove-worktree+branch")
        self.assertNotIn("remote_offer", row)  # only merged PRs offer the remote branch

    def test_local_work_without_pr_is_active(self):
        wt = self.worktree("feat/wip")
        self.commit(wt, "w.txt", "w\n", "wip")
        row = self.scan()["feat/wip"]
        self.assertEqual((row["action"], row["kind"]), ("keep", "active"))

    def test_default_current_and_primary_are_kept(self):
        wt, _ = self.shipped_branch("feat/here")
        rows = self.scan(cwd=wt)
        self.assertEqual(rows["main"]["reason"], "default branch")
        self.assertIn("current branch", rows["feat/here"]["reason"])
        # A finished branch checked out in the primary worktree stays.
        self.git(self.repo, "checkout", "-q", "-b", "feat/primary", "origin/main")
        self.commit(self.repo, "p.txt", "p\n", "p")
        self.git(self.repo, "push", "-q", "-u", "origin", "feat/primary")
        self.git(self.repo, "push", "-q", "origin", "--delete", "feat/primary")
        rows = self.scan(cwd=wt)
        self.assertEqual(rows["feat/primary"]["reason"], "checked out in the primary worktree")

    def test_gh_failure_falls_back_to_git_checks(self):
        self.shipped_branch("feat/a")
        self.env["FAKE_GH_FAIL"] = "1"
        p = self.wrap("scan", "--json")
        res = json.loads(p.stdout)["repos"][0]
        self.assertTrue(any("gh failed" in w for w in res["warnings"]))
        row = {r["branch"]: r for r in res["rows"]}["feat/a"]
        self.assertEqual(row["pr"], "unknown")
        # Squash-merged and its remote branch deleted: without the PR, git alone sees
        # a commit on no remote, so it stays.
        self.assertEqual((row["action"], row["kind"]), ("keep", "safety"))
        self.assertIn("not on any remote", row["reason"])

    def test_text_table_for_a_remote_not_on_github(self):
        self.git(self.repo, "remote", "set-url", "origin", str(self.bare))
        self.worktree("feat/x")
        p = self.wrap("scan", "--all-rows")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("feat/x", p.stdout)
        self.assertIn("n/a", p.stdout)

    def test_remote_branch_offered_only_when_merged_and_unchanged(self):
        self.shipped_branch("feat/kept-remote", delete_remote=False)
        row = self.scan()["feat/kept-remote"]
        self.assertEqual(row["action"], "remove-worktree+branch")
        self.assertIn("still exists", row.get("remote_offer", ""))
        self.wrap("apply")  # no --delete-remote: the remote branch stays
        self.assertIn("feat/kept-remote", self.git(self.bare, "branch", "--list"))

    def orphan(self, branch, state="MERGED"):
        """A shipped branch whose local branch and worktree are gone but whose remote branch stays."""
        wt, head = self.shipped_branch(branch, state=state, delete_remote=False)
        self.git(self.repo, "worktree", "remove", str(wt))
        self.git(self.repo, "branch", "-D", branch)
        return head

    def remote_has(self, branch):
        return branch in self.git(self.bare, "branch", "--list", branch)

    def test_orphaned_remote_branch_of_merged_pr_is_deleted_only_with_delete_remote(self):
        # An earlier apply removed the local branch; origin/feat/x is still the PR's head.
        self.orphan("feat/x")
        row = self.scan("--branch", "feat/x")["feat/x"]
        self.assertEqual((row["action"], row["kind"]), ("delete-remote", "remove"))
        self.assertTrue(row["remote_only"])
        self.assertIn("still exists", row.get("remote_offer", ""))
        self.assertIn("feat/x", self.wrap("scan", "--branch", "feat/x").stdout)
        p = self.wrap("apply", "--branch", "feat/x")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertIn("--delete-remote", p.stdout)  # says why it kept it, not just the header
        self.assertTrue(self.remote_has("feat/x"))
        p = self.wrap("apply", "--branch", "feat/x", "--delete-remote")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertIn("git push origin --delete feat/x", p.stdout)
        self.assertFalse(self.remote_has("feat/x"))

    def test_orphaned_remote_branch_is_kept_unless_merged_and_unchanged(self):
        self.orphan("feat/open", state="OPEN")
        self.orphan("feat/closed", state="CLOSED")
        self.orphan("feat/moved")
        other = self.worktree("other", base="origin/feat/moved")
        self.commit(other, "late.txt", "late\n", "pushed after the merge")
        self.git(other, "push", "-q", "origin", "HEAD:feat/moved")
        names = ["feat/open", "feat/closed", "feat/moved"]
        args = [a for n in names for a in ("--branch", n)]
        rows = self.scan(*args)
        self.assertIn("PR #7 is open", rows["feat/open"]["reason"])
        self.assertIn("closed without merging", rows["feat/closed"]["reason"])
        self.assertIn("not PR #7's last head", rows["feat/moved"]["reason"])
        for n in names:
            self.assertEqual((rows[n]["action"], rows[n]["kind"]), ("keep", "safety"), n)
            self.assertNotIn("remote_offer", rows[n])
        p = self.wrap("apply", *args, "--delete-remote")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        for n in names:
            self.assertTrue(self.remote_has(n), n)
        self.env["FAKE_GH_FAIL"] = "1"
        self.orphan("feat/x")
        row = self.scan("--branch", "feat/x")["feat/x"]
        self.assertEqual((row["action"], row["kind"]), ("keep", "safety"))
        self.assertIn("PR state unknown", row["reason"])
        self.wrap("apply", "--branch", "feat/x", "--delete-remote")
        self.assertTrue(self.remote_has("feat/x"))

    def test_remote_delete_refuses_a_branch_that_moved_since_the_fetch(self):
        self.orphan("feat/x")
        self.scan("--branch", "feat/x")  # fetches
        main = self.git(self.repo, "rev-parse", "origin/main")
        self.git(self.bare, "update-ref", "refs/heads/feat/x", main)  # moves on the remote only
        p = self.wrap("apply", "--no-fetch", "--branch", "feat/x", "--delete-remote")
        self.assertEqual(p.returncode, 1, p.stdout + p.stderr)
        self.assertIn("FAILED", p.stdout)
        self.assertTrue(self.remote_has("feat/x"))

    def test_branch_filter_limits_scan_and_apply(self):
        wt_a, _ = self.shipped_branch("feat/a")
        wt_b, _ = self.shipped_branch("feat/b")
        rows = self.scan("--branch", "feat/a")
        self.assertEqual(set(rows), {"feat/a"})
        self.wrap("apply", "--branch", "feat/a")
        self.assertFalse(wt_a.exists())
        self.assertTrue(wt_b.exists())

    def test_missing_worktree_dir_is_pruned(self):
        wt, _ = self.shipped_branch("feat/vanished")
        subprocess.run(["rm", "-rf", str(wt)], check=True)
        rows = self.scan()
        self.assertTrue(any(r["action"] == "prune" for r in rows.values()))
        p = self.wrap("apply")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertEqual(self.git(self.repo, "branch", "--list", "feat/vanished"), "")

    def test_all_dir_finds_each_repo_once(self):
        self.shipped_branch("feat/a")
        p = self.wrap("scan", "--json", "--all", str(self.tmp))
        repos = json.loads(p.stdout)["repos"]
        self.assertEqual([r["repo"] for r in repos], ["example-org/widgets"])

    def test_note_path_is_outside_repos(self):
        p = self.wrap("note-path", "--branch", "feat/a")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(p.stdout.strip(), str(self.tmp / "notes" / "example-org--widgets--feat-a.md"))
        self.env["WRAP_NOTES_DIR"] = str(self.repo / "notes")
        self.assertEqual(self.wrap("note-path").returncode, 2)


if __name__ == "__main__":
    unittest.main()
