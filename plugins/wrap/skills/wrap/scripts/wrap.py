#!/usr/bin/env python3
"""Find finished worktrees and branches, and remove them only when it is safe.

    wrap.py scan  [PATH ...] [--all [DIR]] [--branch B ...] [--no-fetch] [--json] [--all-rows]
    wrap.py apply [PATH ...] [--all [DIR]] [--branch B ...] [--no-fetch] [--delete-remote] [--json]
    wrap.py note-path [PATH] [--branch B]

scan is read-only apart from `git fetch --prune`. It prints one row per local
branch and per worktree with no branch: the PR and its state, the action
(remove-worktree+branch, remove-branch, prune, delete-remote, keep) and the
reason. A --branch B with no local branch but a remote one gets a remote-only
row: delete-remote when B's PR merged and the remote tip is still its head,
otherwise keep.

apply scans again, so every check runs on the state as it is now, then acts
only on rows whose action is not keep: `git worktree remove` (never --force),
`git branch -D`, `git worktree prune`. With --delete-remote it also deletes
remote branches whose PR merged and whose tip is still the PR's head, with a
lease on that tip so a branch that moved since the fetch is left alone.

Scope: the repo containing the current directory; PATHs name other repos, or
directories to search for repos (two levels deep); --all searches DIR, by
default the directory holding the current repo's primary worktree. Worktrees
of one repo are scanned once.

PR state comes from `gh pr list --head <branch> --state all`. Without gh, or
when it fails, PR state is "unknown" and only the git checks decide.

Exit: 0 ok, 1 an apply step failed, 2 usage or setup error.
Python 3.9+, stdlib only.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

KEEP = "keep"
REMOVE_WT = "remove-worktree+branch"
REMOVE_BRANCH = "remove-branch"
PRUNE = "prune"
DELETE_REMOTE = "delete-remote"

IN_PROGRESS = {
    "rebase-merge": "a rebase",
    "rebase-apply": "a rebase or am",
    "MERGE_HEAD": "a merge",
    "CHERRY_PICK_HEAD": "a cherry-pick",
    "REVERT_HEAD": "a revert",
    "BISECT_LOG": "a bisect",
}
SKIP_DIRS = {"node_modules", ".venv", "venv", "vendor", "target", "dist", "build"}


class WrapError(Exception):
    pass


def run(cmd, cwd=None, timeout=120):
    try:
        p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    except FileNotFoundError:
        return 127, "", f"{cmd[0]}: not found"
    except subprocess.TimeoutExpired:
        return 124, "", f"timed out after {timeout}s"
    return p.returncode, p.stdout, p.stderr


def git(repo, *args, check=True, timeout=120):
    rc, out, err = run(["git", "-C", str(repo), *args], timeout=timeout)
    if check and rc != 0:
        raise WrapError(f"git {' '.join(args)} failed in {repo}: {err.strip()}")
    return out if check else (rc, out, err)


def ok(repo, *args):
    return git(repo, *args, check=False)[0] == 0


def real(p):
    return os.path.realpath(os.path.expanduser(str(p)))


def tilde(p):
    home = real(Path.home())
    p = str(p)
    return "~" + p[len(home):] if p == home or p.startswith(home + os.sep) else p


# ---------- discovery ----------

def is_repo(path):
    return (Path(path) / ".git").exists()


def find_repos(root, depth=2):
    found = []
    root = Path(root)
    if is_repo(root):
        return [root]
    if depth == 0 or not root.is_dir():
        return found
    try:
        children = sorted(root.iterdir())
    except OSError:
        return found
    for c in children:
        if not c.is_dir() or c.is_symlink() or c.name.startswith(".") or c.name in SKIP_DIRS:
            continue
        if is_repo(c):
            found.append(c)
        else:
            found.extend(find_repos(c, depth - 1))
    return found


def common_dir(path):
    return real(git(path, "rev-parse", "--path-format=absolute", "--git-common-dir").strip())


def resolve_scope(paths, all_dir, cwd):
    """Return one representative path per distinct repository."""
    candidates = []
    if all_dir is not None:
        if all_dir == "":
            here = git(cwd, "rev-parse", "--show-toplevel", check=False)
            if here[0] != 0:
                raise WrapError("--all with no directory needs to run inside a repo")
            primary = worktrees(here[1].strip())[0]["path"]
            all_dir = str(Path(primary).parent)
        candidates.extend(find_repos(real(all_dir)))
    for p in paths:
        rp = real(p)
        if not os.path.isdir(rp):
            raise WrapError(f"not a directory: {p} (resolved to {rp}; pass a path from where you run this, "
                            "or an absolute one)")
        if is_repo(rp) or ok(rp, "rev-parse", "--git-dir"):
            # Let git's own error through: a repo git can't read must not look like "no repos here".
            candidates.append(Path(git(rp, "rev-parse", "--show-toplevel").strip()))
        else:
            candidates.extend(find_repos(rp))
    if not paths and all_dir is None:
        rc, out, _ = git(cwd, "rev-parse", "--show-toplevel", check=False)
        if rc != 0:
            raise WrapError("not inside a git repository; pass a path or --all DIR")
        candidates.append(Path(out.strip()))
    seen, repos = set(), []
    for c in candidates:
        try:
            key = common_dir(c)
        except WrapError:
            continue
        if key not in seen:
            seen.add(key)
            repos.append(str(c))
    return repos


# ---------- git facts ----------

def worktrees(repo):
    out = git(repo, "worktree", "list", "--porcelain")
    items, cur = [], {}
    for line in out.splitlines() + [""]:
        if not line:
            if cur:
                items.append(cur)
            cur = {}
            continue
        key, _, val = line.partition(" ")
        if key == "worktree":
            cur = {"path": val}
        elif key == "HEAD":
            cur["head"] = val
        elif key == "branch":
            cur["branch"] = val.removeprefix("refs/heads/")
        elif key in ("detached", "bare"):
            cur[key] = True
        elif key in ("locked", "prunable"):
            cur[key] = val or True
    for i, w in enumerate(items):
        w["primary"] = i == 0
    return items


def pick_remote(repo):
    remotes = git(repo, "remote").split()
    return "origin" if "origin" in remotes else (remotes[0] if remotes else None)


def default_branch(repo, remote):
    if remote:
        rc, out, _ = git(repo, "symbolic-ref", "--quiet", "--short", f"refs/remotes/{remote}/HEAD", check=False)
        if rc == 0 and "/" in out.strip():
            return out.strip().split("/", 1)[1]
    for b in ("main", "master", "trunk", "develop"):
        if (remote and ok(repo, "show-ref", "--verify", "--quiet", f"refs/remotes/{remote}/{b}")) or ok(
            repo, "show-ref", "--verify", "--quiet", f"refs/heads/{b}"
        ):
            return b
    return None


def github_repo(repo, remote):
    if not remote:
        return None
    # The configured URL, not get-url, which applies url.*.insteadOf rewrites.
    rc, url, _ = git(repo, "config", "--get", f"remote.{remote}.url", check=False)
    m = re.search(r"(?:@|//)([^/:]*github[^/:]*)[:/]([^/]+)/([^/]+?)(?:\.git)?/?$", url.strip())
    if not m:
        return None
    host, owner, name = m.groups()
    return {"host": host, "owner": owner, "name": name}


def worktree_state(path):
    st = {"dirty": [], "in_progress": None, "ignored": []}
    rc, out, err = git(path, "status", "--porcelain=v1", "--ignored=traditional", "--untracked-files=normal",
                       check=False)
    if rc != 0:
        st["error"] = (err.strip().splitlines() or ["git status failed"])[-1]
        return st
    lines = [l for l in out.splitlines() if l]
    st["dirty"] = [l for l in lines if not l.startswith("!! ")]
    st["ignored"] = [l[3:] for l in lines if l.startswith("!! ")]
    gd = git(path, "rev-parse", "--absolute-git-dir").strip()
    for name, what in IN_PROGRESS.items():
        if os.path.exists(os.path.join(gd, name)):
            st["in_progress"] = what
            break
    return st


def gh_prs(gh, branch, cwd):
    """PRs whose head is this branch, newest first, or None when gh can't answer."""
    cmd = ["gh", "pr", "list", "--head", branch, "--state", "all", "--limit", "20",
           "-R", f"{gh['host']}/{gh['owner']}/{gh['name']}",
           "--json", "number,state,url,headRefOid,isCrossRepository,updatedAt"]
    rc, out, err = run(cmd, cwd=cwd, timeout=60)
    if rc != 0:
        return None, (err.strip().splitlines() or ["gh failed"])[-1]
    try:
        prs = json.loads(out or "[]")
    except json.JSONDecodeError:
        return None, "gh returned non-JSON"
    prs = [p for p in prs if not p.get("isCrossRepository")]
    prs.sort(key=lambda p: p.get("updatedAt") or "", reverse=True)
    return prs, None


def choose_pr(prs, tip):
    if not prs:
        return None
    opened = [p for p in prs if p["state"] == "OPEN"]
    if opened:
        return opened[0]
    for p in prs:
        if p.get("headRefOid") == tip:
            return p
    merged = [p for p in prs if p["state"] == "MERGED"]
    return merged[0] if merged else prs[0]


# ---------- decision ----------

def decide(f):
    """Pure decision over one branch's facts. Returns (action, kind, reason).

    kind: "remove", "safety" (kept because removing it could lose work or break
    something) or "active" (kept because nothing says it is finished).
    """
    wt = f.get("worktree")
    pr = f.get("pr")
    pr_state = pr["state"] if isinstance(pr, dict) else None
    pr_ref = f"PR #{pr['number']}" if isinstance(pr, dict) else None

    if f.get("is_default"):
        return KEEP, "safety", "default branch"
    if f.get("is_current"):
        return KEEP, "safety", "current branch (you are in this worktree)"
    if wt and wt.get("primary"):
        return KEEP, "safety", "checked out in the primary worktree"
    if pr_state == "OPEN":
        return KEEP, "safety", f"{pr_ref} is open"

    if pr_state == "MERGED":
        why = f"{pr_ref} merged"
    elif pr_state == "CLOSED":
        why = f"{pr_ref} closed without merging"
    elif f.get("upstream_gone"):
        why = "upstream branch is gone"
    elif f.get("merged_into_default") and (f.get("moved") or f.get("own_upstream")):
        why = f"fully merged into {f.get('default_branch')}"
    elif f.get("merged_into_default") and wt:
        return KEEP, "active", "no commits of its own yet (new branch?)"
    elif f.get("merged_into_default"):
        why = f"no commits beyond {f.get('default_branch')} and not checked out"
    else:
        unknown = " (PR state unknown)" if f.get("pr") == "unknown" else ""
        return KEEP, "active", "no merged or closed PR, not merged into " + str(f.get("default_branch")) + unknown

    if wt:
        if wt.get("locked"):
            return KEEP, "safety", f"{why}, but the worktree is locked"
        st = wt.get("state") or {}
        if st.get("error"):
            return KEEP, "safety", f"{why}, but git status failed: {st['error']}"
        if st.get("in_progress"):
            return KEEP, "safety", f"{why}, but {st['in_progress']} is in progress"
        if st.get("dirty"):
            n = len(st["dirty"])
            return KEEP, "safety", f"{why}, but the worktree has {n} uncommitted or untracked change{'s' * (n != 1)}"

    if pr_state in ("MERGED", "CLOSED"):
        within = f.get("tip_in_pr_head")
        if within is False:
            return KEEP, "safety", f"{why}, but the branch has commits after {pr_ref}'s last head"
        if within is None and f.get("unpushed", 0) > 0:
            return KEEP, "safety", f"{why}, but can't confirm its commits reached {pr_ref} (PR head not fetched)"
        # A closed PR's work is in no branch; once its remote branch is gone it survives only
        # as the PR's ref, which counts as no remote here.
        if pr_state == "CLOSED" and f.get("unpushed", 0) > 0:
            n = f["unpushed"]
            return KEEP, "safety", f"{why}, and {n} commit{'s' * (n != 1)} on no remote branch (only on the PR)"
    elif f.get("unpushed", 0) > 0:
        n = f["unpushed"]
        return KEEP, "safety", f"{why}, but {n} commit{'s' * (n != 1)} not on any remote"

    return (REMOVE_WT if wt else REMOVE_BRANCH), "remove", why


def decide_remote_only(f):
    """Decision for a branch that exists only on the remote. Returns (action, kind, reason).

    Deletable only when its PR merged and the remote tip is still that PR's head; anything
    else could be work that lives nowhere else, so it stays.
    """
    pr = f.get("pr")
    ref = f"{f['remote']}/{f['branch']}"
    if f.get("is_default"):
        return KEEP, "safety", "default branch"
    if pr == "unknown":
        return KEEP, "safety", f"no local branch; {ref} kept, PR state unknown"
    if pr == "n/a":
        return KEEP, "safety", f"no local branch; {ref} kept, the remote is not on GitHub so no PR to check"
    if not isinstance(pr, dict):
        return KEEP, "safety", f"no local branch; {ref} kept, no PR for it"
    pr_ref = f"PR #{pr['number']}"
    if pr["state"] == "OPEN":
        return KEEP, "safety", f"{pr_ref} is open"
    if pr["state"] != "MERGED":
        return KEEP, "safety", f"{pr_ref} closed without merging; {ref} may hold its only copy"
    if f.get("remote_tip") != pr.get("headRefOid"):
        return KEEP, "safety", f"{pr_ref} merged, but {ref}'s tip is not {pr_ref}'s last head (pushed to since?)"
    return DELETE_REMOTE, "remove", f"{pr_ref} merged; its local branch is already gone"


def remote_offer(f):
    pr = f.get("pr")
    if isinstance(pr, dict) and pr["state"] == "MERGED" and f.get("remote_tip") and f["remote_tip"] == pr.get("headRefOid"):
        return f"{f['remote']}/{f['branch']} still exists"
    return None


# ---------- scan ----------

def scan_repo(repo, cwd, fetch=True, only=None, use_gh=True):
    warnings = []
    wts = worktrees(repo)
    primary = wts[0]["path"]
    remote = pick_remote(primary)
    if fetch and remote:
        rc, _, err = git(primary, "fetch", "--prune", "--quiet", remote, check=False, timeout=300)
        if rc != 0:
            warnings.append(f"git fetch --prune {remote} failed ({(err.strip().splitlines() or ['?'])[-1]}); "
                            "results use the last fetch. In a sandbox, run it outside.")
    default = default_branch(primary, remote)
    base = None
    if default:
        if remote and ok(primary, "show-ref", "--verify", "--quiet", f"refs/remotes/{remote}/{default}"):
            base = f"refs/remotes/{remote}/{default}"
        elif ok(primary, "show-ref", "--verify", "--quiet", f"refs/heads/{default}"):
            base = f"refs/heads/{default}"
    has_remote_refs = bool(git(primary, "for-each-ref", "--count=1", "refs/remotes").strip())

    rc, top, _ = git(cwd, "rev-parse", "--show-toplevel", check=False)
    cwd_top = real(top.strip()) if rc == 0 else None

    by_branch = {}
    rows = []
    for w in wts:
        w["current"] = cwd_top is not None and real(w["path"]) == cwd_top
        if w.get("bare"):
            continue
        if w.get("branch"):
            by_branch[w["branch"]] = w
            continue
        if w.get("prunable"):
            rows.append({"path": w["path"], "branch": None, "pr": None, "action": PRUNE, "kind": "remove",
                         "reason": "worktree directory is gone"})
        elif not only:
            reason = "you are in this worktree" if w["current"] else (
                "primary worktree" if w["primary"] else "detached HEAD; no branch to judge it by")
            rows.append({"path": w["path"], "branch": None, "pr": None, "action": KEEP, "kind": "safety",
                         "reason": reason})

    fmt = "%(refname:short)%00%(objectname)%00%(upstream)%00%(upstream:track)"
    branches = []
    for line in git(primary, "for-each-ref", "refs/heads", f"--format={fmt}").splitlines():
        name, tip, upstream, track = line.split("\0")
        if only and name not in only:
            continue
        branches.append({"branch": name, "tip": tip, "upstream": upstream or None, "upstream_gone": track == "[gone]"})
    remote_only = []
    if only:
        missing = set(only) - {b["branch"] for b in branches}
        for m in sorted(missing):
            rc, out, _ = (git(primary, "rev-parse", "--verify", "--quiet", f"refs/remotes/{remote}/{m}", check=False)
                          if remote else (1, "", ""))
            if rc == 0:
                # Its local branch is gone (an earlier apply, say) but the remote one is not.
                remote_only.append({"branch": m, "tip": out.strip()})
            else:
                warnings.append(f"no local or remote branch named {m}")

    gh = github_repo(primary, remote) if use_gh else None
    prs = {}
    if gh:
        names = [b["branch"] for b in branches + remote_only if b["branch"] != default]
        with ThreadPoolExecutor(max_workers=8) as ex:
            results = dict(zip(names, ex.map(lambda n: gh_prs(gh, n, primary), names)))
        errors = {e for _, e in results.values() if e}
        if errors:
            warnings.append(f"gh failed for {sum(1 for _, e in results.values() if e)} branch(es): "
                            f"{sorted(errors)[0]}. In a sandbox, run gh outside it.")
        prs = results

    for b in branches:
        name, tip = b["branch"], b["tip"]
        w = by_branch.get(name)
        f = dict(b)
        f["default_branch"] = default
        f["is_default"] = name == default
        f["is_current"] = bool(w and w["current"])
        f["remote"] = remote
        # A branch cut from origin/<default> tracks it; that is not a branch of its own on the remote.
        f["own_upstream"] = bool(b["upstream"]) and b["upstream"] not in (
            f"refs/remotes/{remote}/{default}", f"refs/heads/{default}")
        if w:
            if w.get("prunable"):
                f["worktree"] = None
                f["stale_worktree"] = w["path"]
            else:
                f["worktree"] = {"path": w["path"], "primary": w["primary"], "locked": w.get("locked"),
                                 "state": None}
        if f["is_default"] or f["is_current"]:
            f["pr"] = None
        elif gh:
            got, err = prs.get(name, (None, "not queried"))
            f["pr"] = "unknown" if got is None else choose_pr(got, tip)
        else:
            f["pr"] = "unknown" if not use_gh else "n/a"  # n/a: the remote is not on GitHub
        f["unpushed"] = int(git(primary, "rev-list", "--count", tip, "--not", "--remotes").strip()) \
            if has_remote_refs else int(git(primary, "rev-list", "--count", tip).strip())
        f["merged_into_default"] = bool(base) and not f["is_default"] and ok(primary, "merge-base", "--is-ancestor", tip, base)
        rc, out, _ = git(primary, "reflog", "show", "--format=%H", f"refs/heads/{name}", check=False)
        f["moved"] = rc == 0 and len(out.split()) > 1
        pr = f["pr"]
        if isinstance(pr, dict) and pr["state"] != "OPEN":
            head = pr.get("headRefOid")
            if head == tip:
                f["tip_in_pr_head"] = True
            elif head and ok(primary, "cat-file", "-e", f"{head}^{{commit}}"):
                f["tip_in_pr_head"] = ok(primary, "merge-base", "--is-ancestor", tip, head)
            else:
                f["tip_in_pr_head"] = None
        if remote:
            rc, out, _ = git(primary, "rev-parse", "--verify", "--quiet", f"refs/remotes/{remote}/{name}", check=False)
            f["remote_tip"] = out.strip() if rc == 0 else None
        action, kind, reason = decide(f)
        if action != KEEP and f.get("worktree"):
            # git status is the slow part on a big repo, so run it only for a worktree that would go.
            f["worktree"]["state"] = worktree_state(f["worktree"]["path"])
            action, kind, reason = decide(f)
        row = {
            "path": f["worktree"]["path"] if f.get("worktree") else None,
            "branch": name,
            "pr": ({"number": pr["number"], "state": pr["state"], "url": pr.get("url")}
                   if isinstance(pr, dict) else pr),
            "action": action,
            "kind": kind,
            "reason": reason,
            "unpushed": f["unpushed"],
        }
        if f.get("stale_worktree"):
            row["stale_worktree"] = f["stale_worktree"]
        if action != KEEP:
            offer = remote_offer(f)
            if offer:
                row["remote_offer"] = offer
                row["remote_tip"] = f["remote_tip"]
            st = (f.get("worktree") or {}).get("state") or {}
            if st.get("ignored"):
                row["drops_ignored"] = st["ignored"][:8]
        rows.append(row)

    for b in remote_only:
        name, tip = b["branch"], b["tip"]
        f = {"branch": name, "remote": remote, "remote_tip": tip, "is_default": name == default}
        if f["is_default"]:
            f["pr"] = None
        elif gh:
            got, err = prs.get(name, (None, "not queried"))
            f["pr"] = "unknown" if got is None else choose_pr(got, tip)
        else:
            f["pr"] = "unknown" if not use_gh else "n/a"
        action, kind, reason = decide_remote_only(f)
        pr = f["pr"]
        row = {"path": None, "branch": name, "remote_only": True,
               "pr": ({"number": pr["number"], "state": pr["state"], "url": pr.get("url")}
                      if isinstance(pr, dict) else pr),
               "action": action, "kind": kind, "reason": reason}
        if action != KEEP:
            row["remote_offer"] = f"{remote}/{name} still exists"
            row["remote_tip"] = tip
        rows.append(row)

    if any(r.get("stale_worktree") for r in rows) and not any(r["action"] == PRUNE for r in rows):
        rows.append({"path": None, "branch": None, "pr": None, "action": PRUNE, "kind": "remove",
                     "reason": "stale worktree entries whose directory is gone"})

    gh_label = f"{gh['owner']}/{gh['name']}" if gh else None
    return {"repo": gh_label or Path(primary).name, "primary": primary, "default_branch": default,
            "remote": remote, "github": gh, "warnings": warnings, "rows": rows}


# ---------- apply ----------

def delete_remote_branch(result, r):
    """Delete the remote branch only if it is still at the tip the scan saw (and checked)."""
    remote, branch = result["remote"], r["branch"]
    rc, _, err = git(result["primary"], "push", f"--force-with-lease=refs/heads/{branch}:{r['remote_tip']}",
                     remote, "--delete", branch, check=False, timeout=120)
    return {"step": f"git push {remote} --delete {branch}", "error": err.strip() or None}, rc == 0


def apply_repo(result, delete_remote=False):
    primary = result["primary"]
    done, failed, skipped = [], [], []
    pruned = False
    # Prune first: a branch whose worktree directory is gone is still "checked out" until then.
    for r in sorted(result["rows"], key=lambda r: r["action"] != PRUNE):
        if r["action"] == KEEP:
            continue
        if r["action"] == PRUNE:
            if not pruned:
                rc, _, err = git(primary, "worktree", "prune", check=False)
                (done if rc == 0 else failed).append({"step": "git worktree prune", "error": err.strip() or None})
                pruned = True
            continue
        if r["action"] == DELETE_REMOTE:
            if not delete_remote:
                skipped.append({"branch": r["branch"], "path": None,
                                "reason": f"{r['remote_offer']}; deleted only with --delete-remote"})
                continue
            step, good = delete_remote_branch(result, r)
            (done if good else failed).append(step)
            continue
        if r["action"] == REMOVE_WT:
            rc, _, err = git(primary, "worktree", "remove", r["path"], check=False)
            if rc != 0:
                failed.append({"step": f"git worktree remove {r['path']}", "error": err.strip()})
                continue
            done.append({"step": f"git worktree remove {r['path']}"})
        rc, _, err = git(primary, "branch", "-D", r["branch"], check=False)
        if rc != 0:
            failed.append({"step": f"git branch -D {r['branch']}", "error": err.strip()})
            continue
        done.append({"step": f"git branch -D {r['branch']}"})
        if delete_remote and r.get("remote_offer"):
            step, good = delete_remote_branch(result, r)
            (done if good else failed).append(step)
    return done, failed, skipped


# ---------- output ----------

def pr_cell(pr):
    if pr is None:
        return "-"
    if isinstance(pr, str):  # "unknown" or "n/a"
        return pr
    return f"#{pr['number']} {pr['state'].lower()}"


def text_report(results, all_rows=False):
    lines = []
    for res in results:
        lines.append(f"{res['repo']}  ({tilde(res['primary'])}, default {res['default_branch'] or '?'})")
        for w in res["warnings"]:
            lines.append(f"  ! {w}")
        shown = [r for r in res["rows"] if all_rows or r["kind"] != "active"]
        hidden = len(res["rows"]) - len(shown)
        if shown:
            cells = []
            for r in shown:
                target = r["branch"] or "(no branch)"
                if r.get("remote_only"):
                    target = f"{res['remote']}/{target} (remote only)"
                if r["path"]:
                    target = f"{tilde(r['path'])} [{target}]"
                extra = []
                if r.get("remote_offer"):
                    extra.append(f"remote: {r['remote_offer']}")
                if r.get("drops_ignored"):
                    extra.append("drops ignored: " + ", ".join(r["drops_ignored"]))
                reason = r["reason"] + (" (" + "; ".join(extra) + ")" if extra else "")
                cells.append((target, pr_cell(r["pr"]), r["action"], reason))
            heads = ("PATH / BRANCH", "PR", "ACTION", "REASON")
            widths = [max(len(c[i]) for c in cells + [heads]) for i in range(3)]
            fmt = "  {:<%d}  {:<%d}  {:<%d}  {}" % tuple(widths)
            lines.append(fmt.format(*heads))
            order = {"remove": 0, "safety": 1, "active": 2}
            for c, r in sorted(zip(cells, shown), key=lambda x: (order[x[1]["kind"]], x[0][0])):
                lines.append(fmt.format(*c))
        n_rm = sum(1 for r in res["rows"] if r["action"] != KEEP)
        n_safe = sum(1 for r in res["rows"] if r["kind"] == "safety")
        n_act = sum(1 for r in res["rows"] if r["kind"] == "active")
        tail = f"  {n_rm} to remove, {n_safe} kept for safety, {n_act} still active"
        if hidden:
            tail += f" ({hidden} active not shown; --all-rows lists them)"
        lines.append(tail)
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


# ---------- note path ----------

def note_path(repo, branch):
    wts = worktrees(repo)
    primary = wts[0]["path"]
    remote = pick_remote(primary)
    gh = github_repo(primary, remote)
    owner = gh["owner"] if gh else "local"
    name = gh["name"] if gh else Path(primary).name
    if not branch:
        branch = git(repo, "rev-parse", "--abbrev-ref", "HEAD").strip()
    safe = lambda s: re.sub(r"[^A-Za-z0-9._-]+", "-", s).strip("-")
    base = Path(os.path.expanduser(os.environ.get("WRAP_NOTES_DIR", "~/.wrap/notes")))
    path = base / f"{safe(owner)}--{safe(name)}--{safe(branch)}.md"
    probe = base
    while not probe.exists() and probe != probe.parent:
        probe = probe.parent
    if ok(probe, "rev-parse", "--git-dir"):
        raise WrapError(f"notes directory {base} is inside a git repository; set WRAP_NOTES_DIR outside any repo")
    return path


# ---------- main ----------

def main(argv=None):
    ap = argparse.ArgumentParser(prog="wrap.py", description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("scan", "apply"):
        p = sub.add_parser(name)
        p.add_argument("paths", nargs="*")
        p.add_argument("--all", nargs="?", const="", default=None, metavar="DIR", dest="all_dir")
        p.add_argument("--branch", action="append", default=[])
        p.add_argument("--no-fetch", action="store_true")
        p.add_argument("--no-gh", action="store_true")
        p.add_argument("--json", action="store_true")
        if name == "scan":
            p.add_argument("--all-rows", action="store_true")
        else:
            p.add_argument("--delete-remote", action="store_true")
    p = sub.add_parser("note-path")
    p.add_argument("path", nargs="?", default=".")
    p.add_argument("--branch")
    a = ap.parse_args(argv)

    try:
        if a.cmd == "note-path":
            print(note_path(real(a.path), a.branch))
            return 0
        cwd = os.getcwd()
        repos = resolve_scope(a.paths, a.all_dir, cwd)
        if not repos:
            raise WrapError("no git repositories found in scope")
        only = set(a.branch) or None
        results = [scan_repo(r, cwd, fetch=not a.no_fetch, only=only, use_gh=not a.no_gh) for r in repos]
    except WrapError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    if a.cmd == "scan":
        if a.json:
            json.dump({"repos": results}, sys.stdout, indent=2)
            print()
        else:
            sys.stdout.write(text_report(results, a.all_rows))
        return 0

    rc = 0
    report = []
    for res in results:
        done, failed, skipped = apply_repo(res, a.delete_remote)
        kept = [r for r in res["rows"] if r["action"] == KEEP]
        report.append({"repo": res["repo"], "warnings": res["warnings"], "done": done, "failed": failed,
                       "kept": [{"branch": r["branch"], "path": r["path"], "reason": r["reason"]} for r in kept]
                       + skipped})
        rc = 1 if failed else rc
    if a.json:
        json.dump({"repos": report}, sys.stdout, indent=2)
        print()
    else:
        for r in report:
            print(r["repo"])
            for w in r["warnings"]:
                print(f"  ! {w}")
            for d in r["done"]:
                print(f"  done    {d['step']}")
            for d in r["failed"]:
                print(f"  FAILED  {d['step']}: {d['error']}")
            for k in r["kept"]:
                print(f"  kept    {k['branch'] or tilde(k['path'])}: {k['reason']}")
    return rc


if __name__ == "__main__":
    sys.exit(main())
