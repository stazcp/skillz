#!/usr/bin/env python3
"""fieldmanual: survey a codebase, and keep its internal docs honest.

    fieldmanual.py survey [--root DIR] [--docs DIR] [--json]
    fieldmanual.py check  [--root DIR] [--docs DIR] [--max-behind N] [--strict] [--json]
    fieldmanual.py drift  [--root DIR] [--docs DIR] [--json] [PAGE ...]
    fieldmanual.py stamp  [--root DIR] [--docs DIR] [PAGE ...]

With no subcommand it runs `check`, so a copy kept in a repo works as a CI
step: `python3 docs/internal/check.py`.

survey  an inventory to plan the reading from: size, languages, manifests,
        entry points, routes, data model, env variable NAMES, existing docs,
        most-changed files and suggested areas. Reads file names and a few
        manifests, never an env file's values.
check   every path the docs name must exist, every `path#symbol` must still
        hold that symbol, every relative link must resolve, every page must
        say which commit it was checked against, and no page may hold a
        secret-shaped string or a value from a local env file, and nothing
        may point outside the repository. A pointer it cannot check is
        listed (--strict makes it an error). Exit 1 on an error.
drift   per page, what the commits since the page was checked changed in
        the code it names (committed history only); and, since the index was
        checked, what is new that no page names.
stamp   record the commit and date a page was checked against, in its
        frontmatter: the pages named, or with none named every page that
        already carries a stamp. Never through a symlink, never outside the
        docs folder.

Bad input (a docs folder outside the repo, a page that is not UTF-8) exits 2
with one line saying why.

Paths in the docs are relative to --root (default: the current directory,
normally the repository root). Python 3.9+, standard library only. git is
optional, but drift needs it.
"""
import argparse
import datetime
import fnmatch
import hashlib
import json
import os
import re
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

FRONT_RE = re.compile(r"\A---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|\Z)", re.S)
COMMIT_RE = re.compile(r"(?m)^checked_commit:[ \t]*[\"']?([0-9a-f]{7,40}|none)[\"']?[ \t\r]*$")
DATE_RE = re.compile(r"(?m)^checked_date:[ \t]*[\"']?(\d{4}-\d{2}-\d{2})[\"']?[ \t\r]*$")
SOURCES_RE = re.compile(r"(?m)^checked_sources:[ \t]*[\"']?([0-9a-f]{16,64})[\"']?[ \t\r]*$")
BLOCK_START = "<!-- fieldmanual:start -->"
BLOCK_END = "<!-- fieldmanual:end -->"
DEFAULT_DOCS = "docs/internal"
AGENT_FILES = ("AGENTS.md", "CLAUDE.md")
REQUIRED_DOCS = ("README.md",)

# Directories that hold installed or generated files, never the project's own code.
SKIP_DIRS = {
    ".git", "node_modules", "dist", "build", "out", "target", "vendor", ".venv",
    "venv", "__pycache__", ".next", ".nuxt", ".turbo", ".cache", "coverage",
    ".idea", ".vscode", ".gradle", ".tox", ".mypy_cache", ".pytest_cache",
    "bower_components", ".terraform", "Pods", "DerivedData",
}
CODE_EXT = {
    "py", "js", "jsx", "ts", "tsx", "mjs", "cjs", "go", "rs", "java", "kt", "kts",
    "rb", "php", "cs", "fs", "swift", "m", "mm", "c", "h", "cc", "cpp", "hpp",
    "scala", "clj", "ex", "exs", "erl", "hs", "lua", "pl", "r", "dart", "vue",
    "svelte", "sql", "sh", "bash", "zsh", "ps1", "proto", "graphql", "gql",
    "tf", "sol", "zig", "nim", "ml", "elm",
}
MANIFESTS = {
    "package.json", "pyproject.toml", "setup.py", "setup.cfg", "requirements.txt",
    "Pipfile", "go.mod", "Cargo.toml", "pom.xml", "build.gradle", "build.gradle.kts",
    "Gemfile", "composer.json", "mix.exs", "Package.swift", "pubspec.yaml",
    "Makefile", "justfile", "Taskfile.yml", "Dockerfile", "docker-compose.yml",
    "docker-compose.yaml", "compose.yaml", "compose.yml", "pnpm-workspace.yaml",
    "turbo.json", "nx.json", "lerna.json", "deno.json", "CMakeLists.txt",
    "serverless.yml", "vercel.json", "netlify.toml", "fly.toml", "Procfile",
}
ENTRY_NAMES = {
    "main", "index", "app", "server", "cli", "manage", "wsgi", "asgi",
    "__main__", "bot", "worker", "run", "start", "entry", "program",
}
ROUTE_SEGMENTS = {
    "routes", "router", "routers", "api", "controllers", "controller", "handlers",
    "handler", "pages", "endpoints", "views", "commands", "resolvers", "jobs",
    "workers", "tasks", "consumers", "listeners", "webhooks", "middleware",
}
DATA_SEGMENTS = {
    "migrations", "models", "model", "entities", "schema", "schemas", "prisma",
    "drizzle", "db", "database", "repositories", "dao",
}
DATA_FILES = {"schema.prisma", "models.py", "schema.rb", "schema.sql", "schema.ts", "schema.graphql"}
ENV_EXAMPLE_NAMES = {
    ".env.example", ".env.sample", ".env.template", ".env.dist", "env.example",
    "env.sample", "example.env", ".env.defaults",
}
TEST_SEGMENTS = {"test", "tests", "__tests__", "spec", "specs", "e2e", "testing"}
EXAMPLE_SEGMENTS = {"examples", "example", "samples", "sample", "demo", "demos", "fixtures", "benchmarks", "archive"}
GENERATED_SEGMENTS = {"generated", "__generated__", "openapi", "codegen", "gen", "pb", "swagger", "autogen"}
INTERNAL_DOC_RE = re.compile(
    r"(?i)^(architecture|(folder[-_ ]?)?structure|data[-_ ]?model|decisions?|design|internals?|"
    r"overview|how[-_ ]it[-_ ]works|adapters?|security)$")
TEST_FILE_RE = re.compile(r"(\.(spec|test|stories)\.[A-Za-z0-9]+$)|(_test\.[A-Za-z0-9]+$)|(^|/)test_[^/]+$|\.d\.ts$")
LOCKFILES = {
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "uv.lock",
    "Cargo.lock", "Gemfile.lock", "composer.lock", "go.sum", "bun.lockb", "Pipfile.lock",
}

# Secret-shaped strings. Each is (label, compiled pattern).
SECRET_PATTERNS = [
    ("AWS access key id", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("private key block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("GitHub token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}")),
    ("Slack token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("API key (sk- form)", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("JSON web token", re.compile(r"\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{5,}")),
    ("URL with a password", re.compile(r"\b[a-z][a-z0-9+.-]*://[^/\s:@<>${}]+:(?!\*+@)[^/\s:@<>${}]{3,}@")),
]
PLACEHOLDER_RE = re.compile(r"(?i)(user(name)?:pass(word)?|example|placeholder|changeme|your[-_])")

MERMAID_TYPES = (
    "flowchart", "graph", "sequenceDiagram", "erDiagram", "classDiagram",
    "stateDiagram", "C4Context", "C4Container", "journey", "gantt", "pie",
    "mindmap", "timeline", "gitGraph", "block-beta", "architecture-beta",
)
MAX_EDGES = 25


# ---------- small helpers ----------

# git here reads committed history (log, rev-list, cat-file, a diff between
# two commits) and the list of files (ls-files); it never compares the working
# tree or refreshes the index, and the script reads file contents itself.
# These options and settings turn off the ways we know of for a repo's own
# git config to start a program on such commands (a file-system monitor, a
# pager, an external diff, signature checks, optional index writes, fetching
# a missing object). There may be others: this is not a sandbox, so use the
# script on repositories you trust.
GIT_SAFE = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.pager=cat",
            "-c", "diff.external=", "-c", "log.showSignature=false", "--no-pager"]
GIT_ENV_DROP = ("GIT_EXTERNAL_DIFF", "GIT_PAGER", "PAGER", "GIT_SSH", "GIT_SSH_COMMAND", "GIT_ASKPASS")


def run_git(root, *args):
    """Return stdout of a git command, or None when git or the repo is missing."""
    env = {k: v for k, v in os.environ.items() if k not in GIT_ENV_DROP}
    env["GIT_OPTIONAL_LOCKS"] = "0"
    env["GIT_NO_LAZY_FETCH"] = "1"
    try:
        p = subprocess.run(["git", "-C", str(root)] + GIT_SAFE + list(args),
                           capture_output=True, text=True, timeout=60, env=env,
                           encoding="utf-8", errors="surrogateescape")
    except (OSError, subprocess.TimeoutExpired):
        return None
    return p.stdout if p.returncode == 0 else None


CONTROL_RE = re.compile(r"[\x00-\x1f\x7f-\x9f\u2028\u2029\ud800-\udfff]")


def esc(text):
    """A name from the repo, safe to print on one line: control characters escaped."""
    return CONTROL_RE.sub(lambda m: "\\x%02x" % ord(m.group(0)) if ord(m.group(0)) < 256
                          else "\\u%04x" % ord(m.group(0)), str(text))


def say(line=""):
    """Print one line of a report. A leading newline is layout; any other is escaped."""
    lead = "\n" if line.startswith("\n") else ""
    print(lead + esc(line[len(lead):]))


class UsageError(Exception):
    """Bad input: reported as one line and exit code 2, never a traceback."""


def inside(path, folder):
    """True when path, with every link resolved, is folder or below it."""
    try:
        Path(path).resolve().relative_to(Path(folder).resolve())
        return True
    except (ValueError, OSError, RuntimeError):
        return False


def docs_dir(root, given):
    """--docs as a folder relative to root. It must sit inside the repo and not be its root."""
    root = Path(root).resolve()
    p = Path(given)
    target = p if p.is_absolute() else root / p
    if not inside(target, root) or target.resolve() == root:
        raise UsageError(f"--docs {given}: the docs folder must be a folder inside the repository "
                         f"(not its root, and not outside it)")
    return target.resolve().relative_to(root).as_posix()


def list_files(root):
    """Project files, relative posix paths. git's view when there is one."""
    out = run_git(root, "ls-files", "-co", "--exclude-standard", "-z")
    if out is not None:
        files = [f for f in out.split("\0") if f]
        return sorted(f for f in files
                      if not (set(f.split("/")[:-1]) & SKIP_DIRS) and (Path(root) / f).is_file())
    found = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            found.append((Path(dirpath) / name).relative_to(root).as_posix())
    return sorted(found)


def ext_of(path):
    name = path.rsplit("/", 1)[-1]
    return name.rsplit(".", 1)[-1].lower() if "." in name[1:] else ""


def is_source(path):
    name = path.rsplit("/", 1)[-1]
    return ext_of(path) in CODE_EXT and name not in LOCKFILES and not name.endswith(".min.js")


def read_text(path, limit=2_000_000):
    try:
        if path.stat().st_size > limit:
            return None
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None


def clip(items, n):
    items = list(items)
    return items[:n], max(0, len(items) - n)


# ---------- survey ----------

def size_class(source_files, source_bytes):
    if source_files <= 80 and source_bytes <= 400_000:
        return "small"
    if source_files <= 800:
        return "medium"
    return "large"


def area_kind(path):
    segments = set(path.strip("/").lower().split("/"))
    if segments & TEST_SEGMENTS:
        return "tests"
    if segments & EXAMPLE_SEGMENTS:
        return "examples"
    if segments & GENERATED_SEGMENTS:
        return "generated?"
    return "code"


def suggest_areas(source, target=12):
    """Group source files into at most `target` areas, losing none.

    Start from the top-level folders, then keep splitting the folder that
    holds the largest share of the core code (not tests or examples) into
    its children, while that keeps the count readable.
    """
    def split(prefix, files):
        groups = defaultdict(list)
        for f in files:
            rest = f[len(prefix):]
            groups[prefix + rest.split("/", 1)[0] + "/" if "/" in rest else ""].append(f)
        return groups

    areas = {}  # path -> files; "" keys become "<prefix> (files directly inside)"
    for path, members in split("", source).items():
        areas[path or ". (files directly inside)"] = members
    done = set()
    while True:
        core = sum(len(m) for p, m in areas.items() if area_kind(p) == "code") or 1
        candidates = [(len(m), p) for p, m in areas.items()
                      if p.endswith("/") and p not in done and area_kind(p) == "code"
                      and len(m) >= 12 and len(m) / core >= 0.3 and p.count("/") <= 3]
        if not candidates:
            break
        _, path = max(candidates)
        done.add(path)
        parts = split(path, areas[path])
        if len([k for k in parts if k]) < 2:
            continue
        del areas[path]
        for sub, members in parts.items():
            areas[sub or path.rstrip("/") + " (files directly inside)"] = members
    total = len(source) or 1
    ranked = sorted(areas.items(), key=lambda kv: -len(kv[1]))
    keep = [kv for kv in ranked if not (len(kv[1]) < 5 and len(kv[1]) / total < 0.02)]
    other = [kv for kv in ranked if kv not in keep]
    if len(keep) > target:
        other += keep[target:]
        keep = keep[:target]
    out = []
    for path, members in keep:
        note = ""
        if len(members) > 150 and path.endswith("/"):
            inside = sorted(((len(m), p) for p, m in split(path, members).items() if p), reverse=True)[:5]
            note = "big: split it between readers by subfolder"
            if inside:
                note += "; largest inside: " + ", ".join(f"{p[len(path):]} ({n})" for n, p in inside)
        out.append({"path": path, "files": len(members), "kind": area_kind(path), "note": note})
    if other:
        other.sort(key=lambda kv: -len(kv[1]))
        names = [f"{p} ({len(m)})" for p, m in other]
        shown = ", ".join(names[:30]) + (f", and {len(names) - 30} more" if len(names) > 30 else "")
        out.append({"path": "(everything else: " + shown + ")",
                    "files": sum(len(m) for _, m in other), "kind": "misc", "note": ""})
    return out


def manifest_notes(root, path):
    """One line on what a manifest declares: scripts and entry points, never values."""
    name = path.rsplit("/", 1)[-1]
    text = read_text(Path(root) / path, 400_000) or ""
    if name == "package.json":
        try:
            data = json.loads(text)
        except ValueError:
            return ""
        if not isinstance(data, dict):
            return ""
        bits = []
        if isinstance(data.get("scripts"), dict):
            bits.append("scripts: " + ", ".join(list(data["scripts"])[:12]))
        for key in ("main", "module"):
            if isinstance(data.get(key), str):
                bits.append(f"{key}: {data[key]}")
        b = data.get("bin")
        if isinstance(b, dict) and b:
            bits.append("bin: " + ", ".join(str(v) for v in b.values()))
        elif isinstance(b, str) and b:
            bits.append("bin: " + b)
        w = data.get("workspaces")
        if isinstance(w, dict):
            w = w.get("packages")
        if isinstance(w, list) and w:
            bits.append("workspaces: " + ", ".join(map(str, w)))
        return "; ".join(bits)
    if name == "pyproject.toml":
        bits = []
        m = re.search(r"(?ms)^\[(?:project\.scripts|tool\.poetry\.scripts)\]\s*\n(.*?)(?=^\[|\Z)", text)
        if m:
            names = re.findall(r"(?m)^\s*([A-Za-z0-9_.-]+)\s*=", m.group(1))
            if names:
                bits.append("scripts: " + ", ".join(names[:12]))
        m = re.search(r'(?m)^name\s*=\s*"([^"]+)"', text)
        if m:
            bits.append("name: " + m.group(1))
        return "; ".join(bits)
    if name in ("Makefile", "justfile"):
        targets = re.findall(r"(?m)^([A-Za-z0-9_.-]+)\s*:(?!=)", text)
        seen = []
        for t in targets:
            if t not in seen and not t.startswith("."):
                seen.append(t)
        return "targets: " + ", ".join(seen[:14]) if seen else ""
    if name == "go.mod":
        m = re.search(r"(?m)^module\s+(\S+)", text)
        return "module: " + m.group(1) if m else ""
    if name == "Cargo.toml":
        if "[workspace]" in text:
            return "workspace"
        m = re.search(r'(?m)^name\s*=\s*"([^"]+)"', text)
        return "crate: " + m.group(1) if m else ""
    return ""


def env_names(root, files):
    """Variable names from example env files. Values are not read into the output."""
    out = {}
    for f in files:
        if f.rsplit("/", 1)[-1] in ENV_EXAMPLE_NAMES:
            text = read_text(Path(root) / f, 200_000) or ""
            names = re.findall(r"(?m)^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=", text)
            if names:
                out[f] = names[:40]
    return out


def survey(root, docs=None):
    root = Path(root)
    given_docs = docs_dir(root, docs) if docs else None
    target = given_docs or DEFAULT_DOCS
    files = list_files(root)
    source = [f for f in files if is_source(f)]
    source_bytes = 0
    sizes = {}
    for f in source:
        try:
            sizes[f] = (root / f).stat().st_size
        except OSError:
            sizes[f] = 0
        source_bytes += sizes[f]
    langs = Counter(ext_of(f) for f in source)
    manifests = [f for f in files if f.rsplit("/", 1)[-1] in MANIFESTS and f.count("/") <= 3]

    entries = []
    for f in source:
        parts = f.split("/")
        stem = parts[-1].split(".", 1)[0]
        shallow = len(parts) <= 3
        if TEST_FILE_RE.search(f):
            continue
        package_root = stem in ("__init__", "lib", "mod") and len(parts) == 2
        if (stem in ENTRY_NAMES and shallow) or package_root or "cmd" in parts[:-1] or parts[0] == "bin":
            entries.append(f)
    entries.sort(key=lambda f: (f.count("/"), f))

    def grouped(segments, names=()):
        dirs = Counter()
        for f in files:
            parts = f.split("/")
            hit = [i for i, p in enumerate(parts[:-1]) if p.lower() in segments]
            if hit:
                dirs["/".join(parts[:hit[0] + 1]) + "/"] += 1
            elif parts[-1] in names or parts[-1].split(".", 1)[0].lower() in segments and is_source(f):
                dirs[f] += 1
        return dirs.most_common(20)

    routes = grouped(ROUTE_SEGMENTS)
    data = grouped(DATA_SEGMENTS, DATA_FILES)
    for f in files:
        if ext_of(f) in ("sql", "prisma", "proto", "graphql") and not any(f.startswith(d) for d, _ in data):
            data.append((f, 1))
    tests = Counter()
    for f in files:
        parts = f.split("/")
        hit = [i for i, p in enumerate(parts[:-1]) if p.lower() in TEST_SEGMENTS]
        if hit:
            tests["/".join(parts[:hit[0] + 1]) + "/"] += 1
    ci = [f for f in files if f.startswith(".github/workflows/") or f in (
        ".gitlab-ci.yml", ".circleci/config.yml", "Jenkinsfile", "azure-pipelines.yml",
        "bitbucket-pipelines.yml", ".travis.yml")]
    docs = [f for f in files if ext_of(f) in ("md", "mdx", "rst", "adoc")]
    doc_dirs = Counter(f.split("/")[0] + "/" for f in docs if "/" in f)
    root_docs = [f for f in docs if "/" not in f]
    stamped = given_docs or find_docs_dir(root, None, quiet=True)
    if stamped and not read_stamp(root, f"{stamped}/README.md")[0]:
        stamped = None
    in_target = [f for f in files if f.startswith(target + "/")]
    # pages someone added by hand inside a set this skill wrote: never stamped
    hand_added = [f for f in doc_files(root, stamped) if not read_stamp(root, f)[0]] if stamped else []
    # two or more pages with internal-doc names in one folder: someone already wrote a set
    by_folder = defaultdict(list)
    for f in docs:
        folder, _, name = f.rpartition("/")
        if folder != (stamped or target) and not f.startswith((stamped or target) + "/") \
                and INTERNAL_DOC_RE.match(name.rsplit(".", 1)[0]):
            by_folder[folder or "."].append(f)
    existing_sets = {k: v for k, v in by_folder.items() if len(v) >= 2}

    churn = []
    log = run_git(root, "log", "--no-show-signature", "-z", "--relative", "--since=12.months", "--name-only", "--pretty=format:",
                  "-n", "2000")
    if log:
        counts = Counter(l for l in re.split(r"[\0\n]", log) if l and is_source(l) and (root / l).exists())
        churn = [(f, n) for f, n in counts.most_common(15) if n > 1]

    tree = defaultdict(lambda: [0, 0])
    for f in files:
        parts = f.split("/")
        for depth in (1, 2):
            if len(parts) > depth:
                key = "/".join(parts[:depth]) + "/"
                tree[key][0] += 1
                tree[key][1] += 1 if is_source(f) else 0
    top_files = [f for f in files if "/" not in f]

    cls = size_class(len(source), source_bytes)
    plan = {
        "small": "read the source yourself; no sub-agents needed",
        "medium": "one reader per area for the 3-6 largest areas, read the rest yourself",
        "large": "one reader per area (up to 10), each under the area brief; you read only "
                 "manifests, entry points and what the readers flag",
    }[cls]
    return {
        "root": root.resolve().name,
        "files": len(files), "source_files": len(source), "source_bytes": source_bytes,
        "size_class": cls, "plan": plan,
        "languages": langs.most_common(8),
        "manifests": [{"path": m, "notes": manifest_notes(root, m)} for m in manifests[:25]],
        "entry_points": entries[:20],
        "routes": routes, "data_model": data[:20],
        "env_names": env_names(root, files),
        "tests": tests.most_common(10), "ci": ci[:10],
        "root_docs": root_docs[:20], "doc_dirs": doc_dirs.most_common(8),
        "agent_files": [f for f in AGENT_FILES if (root / f).exists()],
        # written by someone else: the block goes in only after a yes
        "agent_files_unmarked": [f for f in AGENT_FILES if (root / f).exists()
                                 and BLOCK_START not in (read_text(root / f) or "")],
        "fieldmanual_docs": stamped,
        "target": target,
        "target_taken": [] if stamped == target else in_target[:30],
        "hand_added": hand_added[:30],
        "existing_sets": existing_sets,
        "largest": sorted(sizes.items(), key=lambda kv: -kv[1])[:12],
        "most_changed": churn,
        "top_files": top_files[:40],
        "tree": {k: v for k, v in sorted(tree.items())},
        "areas": suggest_areas(source),
    }


def print_survey(s):
    p = say
    p(f"# survey: {s['root']}")
    p(f"files: {s['files']} ({s['source_files']} source, {s['source_bytes'] // 1024} KB of source)")
    p(f"size class: {s['size_class']} -> {s['plan']}")
    p("languages: " + ", ".join(f"{e} {n}" for e, n in s["languages"]))
    if s["fieldmanual_docs"]:
        p(f"fieldmanual docs already here: {s['fieldmanual_docs']}/ (update them; do not start again)")
    if s["hand_added"]:
        p(f"{s['fieldmanual_docs']}/ also holds pages not written by this skill (never stamp, replace or "
          "remove them without asking): " + ", ".join(s["hand_added"][:10]))
    if s["target_taken"]:
        p(f"{s['target']}/ already holds files this skill did not write (ask before touching them): "
          + ", ".join(s["target_taken"][:10]))
    for folder, pages in s["existing_sets"].items():
        p(f"{folder}/ already looks like a hand-written internal doc set (ask before writing a second "
          "one beside it): " + ", ".join(pages[:10]))
    for f in s["agent_files_unmarked"]:
        p(f"{f} has no fieldmanual block (someone else wrote it: ask before adding the block)")
    p("\n## manifests")
    for m in s["manifests"]:
        p(f"- {m['path']}" + (f" ({m['notes']})" if m["notes"] else ""))
    p("\n## entry point candidates")
    for f in s["entry_points"]:
        p(f"- {f}")
    p("\n## routes, handlers, commands, jobs (by folder, file count)")
    for d, n in s["routes"]:
        p(f"- {d} ({n})")
    p("\n## data model candidates")
    for d, n in s["data_model"]:
        p(f"- {d} ({n})")
    p("\n## env variable names (from example files; values not read)")
    for f, names in s["env_names"].items():
        p(f"- {f}: {', '.join(names)}")
    p("\n## tests and CI")
    for d, n in s["tests"]:
        p(f"- {d} ({n})")
    for f in s["ci"]:
        p(f"- {f}")
    p("\n## existing docs (read as claims to verify, never overwrite)")
    for f in s["root_docs"]:
        p(f"- {f}")
    for d, n in s["doc_dirs"]:
        p(f"- {d} ({n} doc files)")
    p("\n## largest source files")
    for f, n in s["largest"]:
        p(f"- {f} ({n // 1024} KB)")
    if s["most_changed"]:
        p("\n## most changed in the last 12 months")
        for f, n in s["most_changed"]:
            p(f"- {f} ({n} commits)")
    p("\n## tree (depth 2: files, source files)")
    for f in s["top_files"]:
        p(f"- {f}")
    for d, (n, src) in s["tree"].items():
        indent = "  " if d.count("/") == 2 else ""
        p(f"{indent}- {d} ({n}, {src})")
    p("\n## suggested areas")
    for a in s["areas"]:
        p(f"- {a['path']} ({a['files']} source files, {a['kind']})" + (f" [{a['note']}]" if a["note"] else ""))


# ---------- reading docs ----------

class Ref:
    """Something a doc line names: a path (maybe with a symbol) or a link."""
    __slots__ = ("doc", "line", "raw", "path", "symbol", "kind")

    def __init__(self, doc, line, raw, path, symbol, kind):
        self.doc, self.line, self.raw = doc, line, raw
        self.path, self.symbol, self.kind = path, symbol, kind


SPAN_RE = re.compile(r"`([^`\n]+)`")
LINK_RE = re.compile(r"\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
SKIP_SPAN = re.compile(r"[\s=<>|{}$,;!?\"'\\^%&]|://|^[-@/~.]$|^[-@/~+]|[()]$")
LINE_SUFFIX = re.compile(r":\d+(?:-\d+)?(?::\d+)?$")
EXT_RE = re.compile(r"\.[A-Za-z0-9]{1,8}$")


BAD_PATH = re.compile(r"[\t\r\n=<>|{}$,;!?\"'\\^%&]|://")
# file types a bare root name followed by `#symbol` is taken to be a path to
ROOT_FILE_EXT = CODE_EXT | {"md", "mdx", "json", "yaml", "yml", "toml", "ini", "cfg", "txt", "lock", "xml",
                            "gradle", "mk", "dockerfile", "css", "scss", "html"}


def parse_span(text):
    """Split a code span into (path, symbol), or None when it is not a pointer.

    The rule, as SKILL.md states it for writers:
    - `path#symbol` is a pointer whenever the part before `#` reads as a path
      (no leading `/`, `-`, `@`, `~` or `+`). The symbol may be an identifier,
      `Class.method` or `Type::method`, a call such as `run()` (the
      parentheses are dropped), a route such as `POST /loans`, or in Markdown
      a heading as written or as its anchor. A symbol of digits only
      (`owner/repo#123`) is an issue reference, not a pointer.
    - Without `#`: a span with a `/` is a path; a bare name with no `/` is a
      path when the file exists, or when it is a well-known file name
      (`Makefile`, `package.json`). A span starting `../` is a relative
      import as code writes it, not a pointer from the repo root.
    """
    text = text.strip()
    if "#" in text and not text.startswith("#") and "://" not in text:
        path, _, symbol = text.partition("#")
        path = LINE_SUFFIX.sub("", path.strip())
        if path.startswith("./"):
            path = path[2:]
        symbol = symbol.strip().rstrip(".,;")
        if symbol.endswith("()"):
            symbol = symbol[:-2].rstrip()
        if not path or not symbol or symbol.isdigit() or path[0] in "-@/~+" or path.startswith("../"):
            return None
        if BAD_PATH.search(path):
            return None
        return path, symbol
    text = text.rstrip(".,:;")
    if text.startswith("./"):
        text = text[2:]
    if not text or SKIP_SPAN.search(text) or text.startswith("../"):
        return None
    if re.search(r"[()\[\]]", text) and "/" not in text:
        return None  # a call or an index, not a route folder like app/(shop)/[id]/
    path = LINE_SUFFIX.sub("", text)
    if not path or path in (".", ".."):
        return None
    return path, None


def looks_like_path(path, root_entries, symbol=None):
    """True when a span that does not exist was still clearly meant as a path."""
    if " " in path:
        return False  # never claimed as missing; check lists it as cannot check
    if "/" not in path:
        # a bare name: a well-known file, or any root file a `#symbol` points into
        return path in MANIFESTS or (bool(symbol) and ext_of(path) in ROOT_FILE_EXT)
    first = path.split("/", 1)[0]
    if first in SKIP_DIRS:
        return False
    if "*" in path:
        # a pattern under a folder this repo does not have describes files
        # somewhere else (run-time data, another repo), not a claim about this one
        return first in root_entries
    if path.endswith("/"):
        return True
    last = path.rstrip("/").rsplit("/", 1)[-1]
    return first in root_entries or bool(EXT_RE.search(last))


def scan_doc(root, doc_rel, text, only_block=False):
    """Yield (refs, mermaid_blocks, content_lines) for one doc."""
    refs, blocks, content = [], [], []
    in_fence, fence_lang, fence_start, fence_lines = False, "", 0, []
    active = not only_block
    front = FRONT_RE.match(text)
    skip_until = text[:front.end()].count("\n") if front else 0
    for i, line in enumerate(text.splitlines(), 1):
        if i <= skip_until:
            continue
        if only_block:
            if BLOCK_START in line:
                active = True
                continue
            if BLOCK_END in line:
                active = False
                continue
        if not active:
            continue
        stripped = line.strip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            if in_fence:
                if fence_lang == "mermaid":
                    blocks.append((fence_start, fence_lines))
                in_fence = False
            else:
                in_fence, fence_lang = True, stripped[3:].strip().lower()
                fence_start, fence_lines = i, []
            continue
        if in_fence:
            fence_lines.append(line)
            continue
        for m in SPAN_RE.finditer(line):
            parsed = parse_span(m.group(1))
            if parsed:
                refs.append(Ref(doc_rel, i, m.group(1), parsed[0], parsed[1], "span"))
        for m in LINK_RE.finditer(line):
            target = m.group(1)
            if re.match(r"(?i)^([a-z][a-z0-9+.-]*:|#|//)", target):
                continue
            refs.append(Ref(doc_rel, i, target, target.split("#", 1)[0], None, "link"))
        if stripped and not stripped.startswith(("#", "<!--", "|--", "|-")) and stripped != "|":
            content.append(i)
    return refs, blocks, content


def parse_stamp(text):
    """(commit, date) from a page's frontmatter, or (None, None)."""
    m = FRONT_RE.match(text or "")
    if not m:
        return None, None
    commit, date = COMMIT_RE.search(m.group(1)), DATE_RE.search(m.group(1))
    if not (commit and date):
        return None, None
    return commit.group(1), date.group(1)


def find_docs_dir(root, given, quiet=False):
    root = Path(root)
    if given:
        return docs_dir(root, given)
    if (root / DEFAULT_DOCS / "README.md").exists():
        return DEFAULT_DOCS
    for f in list_files(root):
        if f.endswith("/README.md") and f.count("/") <= 4:
            if parse_stamp((read_text(root / f, 200_000) or "")[:2000])[0]:
                return f.rsplit("/", 1)[0]
    return None if quiet else DEFAULT_DOCS


def read_stamp(root, page):
    return parse_stamp((read_text(Path(root) / page, 400_000) or "")[:4000])


HEAD_RE = re.compile(r"(?m)^checked_head:[ \t]*[\"']?([0-9a-f]{7,40})[\"']?[ \t\r]*$")


def read_head_stamp(root, page):
    """The branch HEAD a page was stamped at, when that differs from checked_commit."""
    m = FRONT_RE.match((read_text(Path(root) / page, 400_000) or "")[:4000])
    h = HEAD_RE.search(m.group(1)) if m else None
    return h.group(1) if h else None


def doc_files(root, docs):
    """The Markdown pages of a doc set. Symlinked pages and folders are never followed."""
    root = Path(root)
    base = root / docs
    if base.is_symlink() or not base.is_dir() or not inside(base, root):
        return []
    found = []
    for dirpath, dirnames, filenames in os.walk(base):  # does not descend into linked folders
        dirnames[:] = sorted(d for d in dirnames if not (Path(dirpath) / d).is_symlink())
        for name in filenames:
            path = Path(dirpath) / name
            if name.endswith(".md") and not path.is_symlink() and path.is_file():
                found.append(path.relative_to(root).as_posix())
    return sorted(found)


def collect(root, docs):
    """All refs, mermaid blocks and content lines across the doc set and agent files."""
    root = Path(root)
    refs, blocks, content, texts = [], {}, {}, {}
    for rel in doc_files(root, docs):
        text = read_text(root / rel) or ""
        texts[rel] = text
        r, b, c = scan_doc(root, rel, text)
        refs += r
        blocks[rel] = b
        content[rel] = c
    for name in AGENT_FILES:
        text = read_text(root / name)
        if text and BLOCK_START in text:
            # keep the line numbers of the file: blank out what is outside the block
            inside, kept = False, []
            for line in text.splitlines():
                if BLOCK_START in line:
                    inside = True
                kept.append(line if inside else "")
                if BLOCK_END in line:
                    inside = False
            texts[name] = "\n".join(kept)
            r, _, _ = scan_doc(root, name, text, only_block=True)
            refs += r
    return refs, blocks, content, texts


def resolve(root, ref):
    """(exists, target Path) for a ref. Links resolve from the doc's own folder.

    exists is None when the target is outside the repository (a `..` too
    many, or a link that leads out): such a target is never read.
    """
    root = Path(root)
    if ref.kind == "link":
        base = (root / ref.doc).parent
        target = (base / ref.path) if not ref.path.startswith("/") else root / ref.path.lstrip("/")
    else:
        target = root / ref.path
    if not inside(os.path.normpath(target), root) or (target.exists() and not inside(target, root)):
        return None, target
    if ref.kind != "link" and "*" in ref.path:
        hit = any(inside(p, root) for p in root.glob(ref.path)) if ".." not in ref.path.split("/") else False
        return hit, target
    return target.exists(), target


# Comment line starts by file type. A type not listed here has no comment
# lines skipped: a missed comment is a weaker check, a wrong one a false error.
HASH_COMMENT = re.compile(r"^\s*#(?![\[!])")
SLASH_COMMENT = re.compile(r"^\s*(//|/\*|\*)")
COMMENTS = {}
for _ext in ("py", "rb", "sh", "bash", "zsh", "pl", "r", "yaml", "yml", "toml", "tf", "ex", "exs",
             "nim", "ps1", "mk", "cmake", "dockerfile", "graphql", "gql", "jl", "cr", "coffee"):
    COMMENTS[_ext] = [HASH_COMMENT]
for _ext in ("js", "jsx", "ts", "tsx", "mjs", "cjs", "go", "rs", "java", "kt", "kts", "swift", "c", "h",
             "cc", "cpp", "hpp", "cs", "fs", "scala", "dart", "sol", "zig", "vue", "svelte", "m", "mm",
             "proto", "css", "scss", "less", "groovy", "gradle"):
    COMMENTS[_ext] = [SLASH_COMMENT]
COMMENTS["php"] = [SLASH_COMMENT, HASH_COMMENT]
for _ext in ("sql", "lua", "hs", "elm", "ada"):
    COMMENTS[_ext] = [re.compile(r"^\s*--")]
for _ext in ("clj", "lisp", "el", "scm", "asm", "ini"):
    COMMENTS[_ext] = [re.compile(r"^\s*;")]
COMMENTS["erl"] = [re.compile(r"^\s*%")]
COMMENTS["html"] = [re.compile(r"^\s*<!--")]


def slug(text):
    return re.sub(r"[^\w\- ]", "", text.strip().lower()).replace(" ", "-")


def heading_slugs(text):
    """GitHub-style anchors for a Markdown file's headings."""
    slugs = set()
    for line in text.splitlines():
        m = re.match(r"^#{1,6}\s+(.*?)\s*#*\s*$", line)
        if m:
            slugs.add(slug(m.group(1)))
    return slugs


def symbol_found(body, symbol, kind=""):
    """Whether a file holds a symbol, as far as text can tell.

    kind is the file's extension. An identifier must appear as a whole word
    on a line that is not a comment line for that file type (a `$` before it,
    as in shell or PHP, is fine); `Class.method` and `Type::method` need
    every part. A symbol holding a space or a slash (a route, `POST /loans`)
    is looked for as written, comments included. In Markdown the symbol is a
    heading, as written or as its anchor. Limits: a name in a string or after
    code on the same line still counts.
    """
    if kind in ("md", "mdx"):
        return slug(symbol) in heading_slugs(body)
    if re.search(r"[\s/]", symbol):
        return symbol in body
    skip = COMMENTS.get(kind, [])
    code = "\n".join(l for l in body.splitlines() if not any(c.match(l) for c in skip))
    parts = re.split(r"\.|::", symbol) if re.fullmatch(r"[\w$-]+((\.|::)[\w$-]+)+", symbol) else [symbol]
    return all(re.search(r"(?<![A-Za-z0-9_])" + re.escape(p) + r"(?![A-Za-z0-9_])", code) for p in parts if p)


# ---------- check ----------

def local_env_values(root):
    """(key, value) pairs from local env files. Values are compared, never printed."""
    pairs = []
    for p in sorted(Path(root).glob(".env*")) + sorted(Path(root).glob("*.env")):
        if not p.is_file() or p.name in ENV_EXAMPLE_NAMES:
            continue
        for line in (read_text(p, 200_000) or "").splitlines():
            m = re.match(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$", line)
            if not m:
                continue
            value = m.group(2).strip().strip("\"'")
            mixed = re.search(r"[A-Za-z]", value) and re.search(r"\d", value)
            if len(value) >= 16 or (len(value) >= 8 and mixed):
                if not re.match(r"(?i)^(https?://)?(localhost|127\.0\.0\.1)\b", value):
                    pairs.append((m.group(1), value))
    return pairs


def lint_mermaid(start, lines):
    notes = []
    body = [l for l in lines if l.strip() and not l.strip().startswith("%%")]
    if not body:
        return [(start, "empty mermaid block")]
    first = body[0].strip()
    if not first.startswith(MERMAID_TYPES):
        notes.append((start + 1, f"mermaid block does not start with a diagram type (got '{first[:30]}')"))
    if first.startswith(("flowchart", "graph")):
        edges = sum(1 for l in body if re.search(r"-->|---|-\.->|==>|--o|--x", l))
        if edges > MAX_EDGES:
            notes.append((start, f"diagram has {edges} edges; split it so each one reads at a glance (max {MAX_EDGES})"))
        for off, l in enumerate(lines, 1):
            for m in re.finditer(r"\[([^\]\[\"]+)\]", l):
                label = m.group(1)
                inner = label.strip()
                shaped = (inner.startswith("(") and inner.endswith(")")) or \
                         (inner[:1] in "/\\" and inner[-1:] in "/\\")
                if re.search(r"[(){}]", label) and not shaped:
                    notes.append((start + off, f"unquoted label [{label[:40]}] has brackets; write [\"...\"]"))
    return notes


def stamp_base(root, page, sha):
    """The commit to compare a page against, or None when history cannot say.

    A stamp made on a branch records where the branch left the default branch
    (checked_commit) and the branch's own commit (checked_head). While that
    head is in this history, count from it, so a fresh stamp is never behind.
    """
    head_then = read_head_stamp(root, page)
    if head_then and run_git(root, "merge-base", "--is-ancestor", head_then, "HEAD") is not None:
        return head_then
    if sha and sha != "none" and run_git(root, "cat-file", "-e", sha + "^{commit}") is not None:
        return sha
    return None


def named_paths(refs, doc):
    """The paths a page names, as the stamp's content hash covers them."""
    return sorted({r.path.rstrip("/") for r in refs
                   if r.doc == doc and r.kind == "span" and "*" not in r.path and r.path.rstrip("/")})


def tracked_files(root):
    out = run_git(root, "ls-files", "-z")
    return [f for f in (out or "").split("\0") if f] if out is not None else None


def sources_hash(root, paths, digests=None):
    """A hash of what the named paths hold now: each file's bytes, and for a
    folder its tracked files. Read with Python, not git."""
    root = Path(root)
    digests = {} if digests is None else digests
    if "__tracked__" not in digests:
        digests["__tracked__"] = tracked_files(root)
    tracked = digests["__tracked__"]

    def digest(rel):
        if rel not in digests:
            f = root / rel
            try:
                if f.is_symlink() or not f.is_file() or not inside(f, root):
                    digests[rel] = "-"
                else:
                    h = hashlib.sha256()
                    with open(f, "rb") as fh:
                        for chunk in iter(lambda: fh.read(1 << 20), b""):
                            h.update(chunk)
                    digests[rel] = h.hexdigest()
            except OSError:
                digests[rel] = "-"
        return digests[rel]

    h = hashlib.sha256()
    for rel in paths:
        h.update(rel.encode("utf-8", "surrogateescape") + b"\0")
        target = root / rel
        if not inside(os.path.normpath(target), root) or target.is_symlink():
            h.update(b"-\n")
        elif target.is_file():
            h.update(digest(rel).encode() + b"\n")
        elif target.is_dir() and tracked is not None:
            prefix = rel + "/"
            for f in tracked:
                if f.startswith(prefix):
                    h.update(f.encode("utf-8", "surrogateescape") + b"\0" + digest(f).encode() + b"\n")
        else:
            h.update(b"-\n")
    return h.hexdigest()[:32]


def read_sources_stamp(root, page):
    m = FRONT_RE.match((read_text(Path(root) / page, 400_000) or "")[:4000])
    h = SOURCES_RE.search(m.group(1)) if m else None
    return h.group(1) if h else None


def sources_match(root, page, paths, digests):
    recorded = read_sources_stamp(root, page)
    return bool(recorded) and recorded == sources_hash(root, paths, digests)


def sources_differ(root, page, paths, digests):
    """True only when the page recorded a hash and what it names now differs."""
    recorded = read_sources_stamp(root, page)
    return bool(recorded) and recorded != sources_hash(root, paths, digests)


def check(root, docs, max_behind=None, strict=False):
    root = Path(root)
    errors, warnings, info, cannot = [], [], [], []
    base = root / docs
    if base.is_symlink() or any(p.is_symlink() for p in base.parents if inside(p, root) and p != root):
        errors.append((docs, 0, "the docs folder is a symlink; fieldmanual never follows one (use the real folder)"))
        return {"errors": errors, "warnings": warnings, "info": info, "checked": 0, "cannot_check": cannot}
    if not base.is_dir():
        errors.append((docs, 0, "docs folder not found"))
        return {"errors": errors, "warnings": warnings, "info": info, "checked": 0, "cannot_check": cannot}
    for name in REQUIRED_DOCS:
        if not (base / name).exists():
            errors.append((f"{docs}/{name}", 0, "expected doc is missing"))

    refs, blocks, content, texts = collect(root, docs)
    root_entries = {p.name for p in root.iterdir()}
    checked = 0
    file_cache = {}
    grounded_lines = set()
    for ref in refs:
        planned = ref.doc.rsplit("/", 1)[-1] == "planned.md"
        exists, target = resolve(root, ref)
        where = (ref.doc, ref.line)
        if exists is None:
            checked += 1
            errors.append((*where, f"points outside the repository ({ref.raw})"))
            continue
        if ref.kind == "link":
            checked += 1
            if not exists:
                errors.append((*where, f"broken link ({ref.raw})"))
            continue
        if exists or looks_like_path(ref.path, root_entries, ref.symbol):
            grounded_lines.add(where)
        if exists:
            checked += 1
            if not ref.symbol:
                continue
            why = None
            if "*" in ref.path:
                why = "a symbol after a pattern names no one file"
            elif not target.is_file():
                why = "a symbol needs a file, not a folder"
            else:
                if target not in file_cache:
                    file_cache[target] = read_text(target)
                body = file_cache[target]
                if body is None:
                    why = "the file is too large or unreadable to search"
                elif not symbol_found(body, ref.symbol, ext_of(target.name) or target.name.lower()):
                    errors.append((*where, f"`{ref.path}` no longer contains `{ref.symbol}`"))
            if why:
                cannot.append((*where, f"cannot check `{ref.raw}`: {why}"))
        elif not planned and looks_like_path(ref.path, root_entries, ref.symbol):
            checked += 1
            errors.append((*where, f"missing path `{ref.path}`"))
        elif " " in ref.path and ("/" in ref.path or EXT_RE.search(ref.path)):
            cannot.append((*where, f"cannot check `{ref.raw}`: no such path, and a path with a space may be "
                                   "prose; write the path exactly as it is in the repo"))
    if strict:
        errors += cannot

    for doc, text in texts.items():
        for i, line in enumerate(text.splitlines(), 1):
            for label, pat in SECRET_PATTERNS:
                m = pat.search(line)
                if m and not PLACEHOLDER_RE.search(m.group(0)):
                    errors.append((doc, i, f"secret-shaped string ({label}); name the variable, not its value"))
    for key, value in local_env_values(root):
        for doc, text in texts.items():
            if value in text:
                line = text[:text.index(value)].count("\n") + 1
                errors.append((doc, line, f"holds the value of {key} from a local env file"))

    for doc, found in blocks.items():
        for start, lines in found:
            for line, note in lint_mermaid(start, lines):
                warnings.append((doc, line, note))

    grounded = {}
    for doc, lines in content.items():
        name = doc.rsplit("/", 1)[-1]
        if name in ("planned.md", "decisions.md") or not lines:
            continue
        grounded[doc] = round(100 * sum(1 for i in lines if (doc, i) in grounded_lines) / len(lines))
    if grounded:
        info.append("lines naming a path: " + ", ".join(
            f"{d.rsplit('/', 1)[-1]} {n}%" for d, n in sorted(grounded.items())))

    if not any((root / n).exists() and BLOCK_START in (read_text(root / n) or "") for n in AGENT_FILES):
        warnings.append(("AGENTS.md", 0, "no agent file points at the docs (fieldmanual block not found)"))

    in_git = run_git(root, "rev-parse", "--git-dir") is not None
    has_commits = in_git and run_git(root, "rev-parse", "--verify", "--quiet", "HEAD^{commit}") is not None
    named = defaultdict(set)
    for ref in refs:
        if ref.kind == "span" and "*" not in ref.path and (root / ref.path).exists():
            named[ref.doc].add(ref.path.rstrip("/"))
    digests = {}
    pages = []
    for doc in doc_files(root, docs):
        sha, date = read_stamp(root, doc)
        page = {"page": doc, "commit": sha, "date": date, "behind": None}
        pages.append(page)
        if not sha:
            errors.append((doc, 0, "no stamp: the frontmatter must give checked_commit and checked_date"))
            continue
        if not in_git:
            continue
        if sha == "none":
            if has_commits and max_behind is not None:
                errors.append((doc, 0, "stamped before the repo had a commit (checked_commit: none); "
                                       "cannot tell how far behind it is: re-check the page and stamp it again"))
            continue
        base = stamp_base(root, doc, sha)
        if base is None and not sources_match(root, doc, named_paths(refs, doc), digests):
            msg = (f"checked_commit {sha[:10]} is not in this clone (squashed away, or a shallow clone), and "
                   "what the page names has changed since")
            if max_behind is not None:
                errors.append((doc, 0, msg + "; cannot tell how far behind it is (fetch full history)"))
            else:
                warnings.append((doc, 0, msg))
            continue
        specs = [":(literal)" + p for p in sorted(named.get(doc, ()))[:300]]
        if base is None or not specs:
            page["behind"] = 0
        else:
            n = run_git(root, "rev-list", "--count", f"{base}..HEAD", "--", *specs)
            page["behind"] = int(n.strip()) if n and n.strip().isdigit() else None
            # commits can touch a file and leave it as it was (a squash merge
            # of the branch the page was stamped on): unchanged content is current
            if page["behind"] != 0 and sources_match(root, doc, named_paths(refs, doc), digests):
                page["behind"] = 0
        if max_behind is not None and page["behind"] == 0 \
                and sources_differ(root, doc, named_paths(refs, doc), digests):
            page["uncommitted"] = True
        if max_behind is None:
            continue
        if page.get("uncommitted"):
            errors.append((doc, 0, "uncommitted changes: what this page names differs from when it was stamped, "
                                   "with no commit to explain it; commit, then re-check the page and stamp it"))
        elif page["behind"] is None:
            errors.append((doc, 0, "cannot tell how many commits have touched what this page names "
                                   "(git could not count them)"))
        elif page["behind"] > max_behind:
            errors.append((doc, 0, f"{page['behind']} commits have touched what this page names since it "
                                   f"was checked (limit {max_behind}); run the update"))
    return {"errors": errors, "warnings": warnings, "info": info, "checked": checked,
            "pages": pages, "docs": docs, "cannot_check": cannot}


def print_check(r):
    errs = set(r["errors"])
    for level, rows in (("ERROR", r["errors"]), ("WARN ", r["warnings"]),
                        ("CANNOT", [c for c in r.get("cannot_check", []) if c not in errs])):
        for doc, line, msg in rows:
            say(f"{level} {doc}{':' + str(line) if line else ''}  {msg}")
    for line in r["info"]:
        say(f"info  {line}")
    stale = [p for p in r.get("pages", []) if p.get("behind")]
    age = ""
    if stale:
        worst = max(stale, key=lambda p: p["behind"])
        age = (f"; {len(stale)} pages name code changed since they were checked, most: "
               f"{worst['page']} ({worst['behind']} commits since {worst['date']})")
    cannot = len(r.get("cannot_check", []))
    say(f"fieldmanual check: {len(r['errors'])} errors, {len(r['warnings'])} warnings, "
        f"{r['checked']} paths and links checked in {len(r.get('pages', []))} pages{age}"
        + (f"; {cannot} pointers it cannot check (--strict makes them errors)" if cannot else ""))


# ---------- drift ----------

def changes_since(root, sha):
    """({path: status}, basis): what the commits since a stamped commit changed,
    plus files git does not track yet.

    Committed history only: git never compares the working tree here, so
    uncommitted edits to tracked files do not show. None when the commit is
    not in this clone: a date is no stand-in, since a commit merged later can
    carry an earlier date, so the caller says it cannot tell.
    """
    if sha in (None, "none") or run_git(root, "cat-file", "-e", sha + "^{commit}") is None:
        return None, None
    out = run_git(root, "diff", "-z", "--no-ext-diff", "--no-textconv", "--relative", "--name-status", "-M",
                  sha, "HEAD")
    if out is None:
        return None, None
    changes = {}
    tokens = out.split("\0")
    i = 0
    while i < len(tokens) and tokens[i]:
        status = tokens[i]
        if status[:1] in ("R", "C") and i + 2 < len(tokens):
            if status[0] == "R":
                changes[tokens[i + 1]] = "D"
            changes[tokens[i + 2]] = "A"
            i += 3
        else:
            if i + 1 < len(tokens):
                changes[tokens[i + 1]] = status[0]
            i += 2
    for f in (run_git(root, "ls-files", "-z", "-o", "--exclude-standard") or "").split("\0"):
        if f:
            changes.setdefault(f, "A")
    return changes, f"commit {sha[:10]}"


def drift(root, docs, only=()):
    root = Path(root)
    if run_git(root, "rev-parse", "--git-dir") is None:
        return {"error": "not a git repository; drift needs git history"}
    pages = doc_files(root, docs)
    index = f"{docs}/README.md"
    if not pages or index not in pages:
        return {"error": f"no docs index at {index}; run a fresh generation"}
    wanted = {o if o.startswith(docs + "/") else f"{docs}/{o}" for o in only}
    missing = sorted(wanted - set(pages))
    if missing:
        return {"error": "no such page: " + ", ".join(missing)}
    prefix = docs.rstrip("/") + "/"

    def relevant(changes):
        return {f: st for f, st in changes.items()
                if not f.startswith(prefix) and f not in AGENT_FILES
                and not (set(f.split("/")[:-1]) & SKIP_DIRS)}

    refs, _, _, _ = collect(root, docs)
    root_entries = {p.name for p in root.iterdir()}
    by_page = defaultdict(lambda: defaultdict(list))  # page -> path -> [line]
    named_anywhere = set()
    for ref in refs:
        if ref.kind == "span":
            path = ref.path.rstrip("/")
            by_page[ref.doc][path].append(ref.line)
            named_anywhere.add(path)

    cache = {}

    digests = {}

    def since(page):
        """(changes, basis), or (None, "unstamped") / (None, "unknown").

        Counts from the stamp's own branch commit while it is in this history.
        When the page's named files hold exactly what they held when it was
        stamped (say, after a squash merge), the page is current.
        """
        sha, _ = read_stamp(root, page)
        if not sha:
            return None, "unstamped"
        base = stamp_base(root, page, sha)
        if base is None:
            if sources_match(root, page, named_paths(refs, page), digests):
                return {}, "unchanged since it was stamped (same content)"
            return None, "unknown"
        if base not in cache:
            changes, basis = changes_since(root, base)
            cache[base] = (relevant(changes), basis) if changes is not None else (None, "unknown")
        changes, basis = cache[base]
        if changes and page != index and sources_match(root, page, named_paths(refs, page), digests):
            return {}, "unchanged since it was stamped (same content)"
        return changes, basis

    report, unstamped, cannot_tell = [], [], []
    for page in pages:
        if wanted and page not in wanted:
            continue
        changes, basis = since(page)
        if changes is None:
            (unstamped if basis == "unstamped" else cannot_tell).append(page)
            continue
        names = by_page.get(page, {})
        gone, changed, covered = [], [], Counter()
        for path, lines in sorted(names.items()):
            if "*" in path:
                continue
            where = ",".join(map(str, lines[:5]))
            if changes.get(path) == "D" or (not (root / path).exists() and page.rsplit("/", 1)[-1] != "planned.md"
                                            and looks_like_path(path, root_entries)):
                gone.append({"path": path, "lines": where})
            elif path in changes:
                changed.append({"path": path, "status": changes[path], "lines": where})
        folders = sorted((p for p in names if (root / p).is_dir()), key=len, reverse=True)
        for f in changes:
            if f in names:
                continue
            for folder in folders:
                if f.startswith(folder + "/"):
                    covered[folder + "/"] += 1
                    break
        # git sees only commits: an edit not yet committed shows up as the
        # named files holding something other than what they held at the stamp
        uncommitted = not (gone or changed or covered) and sources_differ(root, page, named_paths(refs, page),
                                                                          digests)
        if gone or changed or covered or uncommitted:
            report.append({"page": page, "basis": basis, "gone": gone, "changed": changed,
                           "covered": covered.most_common(8), "uncommitted": uncommitted})

    result = {"docs": docs, "pages": report, "unstamped": unstamped, "cannot_tell": cannot_tell,
              "checked_pages": len(wanted) if wanted else len(pages)}
    if not wanted:
        changes, basis = since(index)
        if changes is None:
            if basis == "unstamped":
                result["error"] = f"{index} has no stamp; run a fresh generation, or stamp it once it is checked"
            return result

        def covered_by(f):
            parent = f
            while "/" in parent:
                parent = parent.rsplit("/", 1)[0]
                if parent in named_anywhere:
                    return parent + "/"
            return None

        new, uncovered = [], []
        for f, status in sorted(changes.items()):
            if status == "D" or f in named_anywhere:
                continue
            cover = covered_by(f)
            if status == "A" and (cover is None or is_source(f)):
                new.append({"path": f, "inside": cover})
            elif cover is None:
                uncovered.append(f)
        always = sorted(f for f in changes if f.rsplit("/", 1)[-1] in MANIFESTS
                        or ext_of(f) in ("sql", "prisma", "proto", "graphql")
                        or f.startswith(".github/workflows/")
                        or f.rsplit("/", 1)[-1] in ENV_EXAMPLE_NAMES)
        source_total = len([f for f in list_files(root) if is_source(f)]) or 1
        source_changed = len([f for f in changes if is_source(f)])
        share = round(100 * source_changed / source_total)
        result.update({"basis": basis, "changed": len(changes), "source_changed": source_changed,
                       "share": share, "regenerate": share >= 50, "new": new,
                       "uncovered": uncovered, "always_recheck": always})
    return result


def print_drift(d):
    if d.get("error"):
        say("fieldmanual drift: " + d["error"])
        return

    def section(title, rows, fmt, n=40, level="##"):
        if not rows:
            return
        say(f"\n{level} {title}")
        shown, more = clip(rows, n)
        for row in shown:
            say("- " + fmt(row))
        if more:
            say(f"- ... and {more} more")

    if "basis" in d:
        say(f"# drift: {d['changed']} files changed since the index was checked ({d['basis']}); "
              f"{d['source_changed']} are source, about {d['share']}% of it")
        if d["regenerate"]:
            say("more than half the source changed: a fresh generation is cheaper than an update; ask first")
    if d.get("cannot_tell"):
        say("\n## cannot tell (the stamped commit is not in this clone: squashed away, or a shallow clone)")
        for page in d["cannot_tell"]:
            say(f"- {page}: fetch full history, or re-read the page and stamp it again")
    if not d["pages"] and not d.get("cannot_tell"):
        say(f"\nno page names code that changed since it was checked ({d['checked_pages']} pages)")
    for page in d["pages"]:
        say(f"\n## {page['page']} (since {page['basis']})")
        for row in page["gone"]:
            say(f"- GONE     {row['path']}  (line {row['lines']}): fix the line")
        for row in page["changed"]:
            say(f"- CHANGED  {row['path']}  (line {row['lines']}): re-read, then confirm or correct")
        for folder, n in page["covered"]:
            say(f"- {n} other files changed inside {folder}: skim for anything the page should say")
        if page.get("uncommitted"):
            say("- uncommitted changes: what this page names differs from when it was stamped, with no commit "
                "to explain it (an edit not yet committed, or the page now names other files); re-read it")
    section("pages with no stamp (never checked)", d["unstamped"], lambda r: r)
    if "basis" in d:
        section("new and named on no page (decide which page should name them)", d["new"],
                lambda r: r["path"] + (f"  (inside {r['inside']})" if r["inside"] else "  (no page names its folder)"))
        section("changed, and no page names the file or its folder (a gap in the docs)", d["uncovered"],
                lambda r: r)
        section("manifests, schema, CI or env examples changed (re-check commands and data model)",
                d["always_recheck"], lambda r: r)


# ---------- stamp ----------

def stamp_commit(root):
    """The commit to record: where this branch left the default branch, else HEAD.

    A commit made on a feature branch disappears when the branch is
    squash-merged, and drift could no longer diff from it.
    """
    head = (run_git(root, "rev-parse", "HEAD") or "").strip()
    if not head:
        return "none"
    default = (run_git(root, "symbolic-ref", "--quiet", "refs/remotes/origin/HEAD") or "").strip()
    if default:
        base = (run_git(root, "merge-base", "HEAD", default) or "").strip()
        if base:
            return base
    return head


def stamp(root, docs, only=()):
    """Record the commit a page was checked against, in its frontmatter.

    With no pages named, only the pages that already carry a stamp (pages
    this skill wrote) are re-stamped; any other page is listed and left as
    it is. Named pages are stamped whether or not they carry one. Pages are
    all read and checked before any is written, and nothing is written
    through a symlink or outside the docs folder.
    """
    root = Path(root).resolve()
    docs = docs_dir(root, docs)
    base = root / docs
    pages = doc_files(root, docs)
    skipped = []
    if only:
        wanted = {o if o.startswith(docs + "/") else f"{docs}/{o}" for o in only}
        missing = sorted(wanted - set(pages))
        if missing:
            print("fieldmanual stamp: no such page (or a symlink, which is never followed): "
                  + ", ".join(esc(m) for m in missing), file=sys.stderr)
            return 1
        pages = [p for p in pages if p in wanted]
    else:
        ours = [p for p in pages if read_stamp(root, p)[0]]
        skipped = [p for p in pages if p not in ours]
        pages = ours
    if not pages:
        print(f"fieldmanual stamp: no stamped pages under {docs}/ to re-stamp; name the pages you wrote "
              "(stamp README.md architecture.md ...)", file=sys.stderr)
        return 1

    texts, bad = {}, []
    for page in pages:
        path = root / page
        try:
            if path.is_symlink() or not inside(path, base):
                raise OSError("not a page inside the docs folder")
            texts[page] = path.read_bytes().decode("utf-8")
        except UnicodeDecodeError:
            bad.append(f"{page} (not UTF-8 text)")
        except OSError as e:
            bad.append(f"{page} ({e.strerror or e})")
    if bad:
        print("fieldmanual stamp: wrote nothing; cannot stamp " + ", ".join(esc(b) for b in bad),
              file=sys.stderr)
        return 2

    commit = stamp_commit(root)
    head = (run_git(root, "rev-parse", "HEAD") or "").strip()
    lines = [f"checked_commit: {commit}", f"checked_date: {datetime.date.today().isoformat()}"]
    if commit != "none" and head and commit != head:
        lines.append(f"checked_head: {head}")
    refused = []
    digests = {}
    page_lines = {}
    for page in pages:
        path = root / page
        text = texts[page]
        refs, _, _ = scan_doc(root, page, text)
        own = lines + [f"checked_sources: {sources_hash(root, named_paths(refs, page), digests)}"]
        page_lines[page] = own
        nl = "\r\n" if "\r\n" in text else "\n"
        m = FRONT_RE.match(text)
        if m:
            new = {l.split(":", 1)[0]: l for l in own}
            body = []
            for l in m.group(1).splitlines():
                key = l.split(":", 1)[0]
                if key in new:
                    l = new.pop(key)
                elif re.match(r"checked_(commit|date|head|sources):", l):
                    continue  # a second copy of a key already replaced, or a stale one
                body.append(l)
            rest = text[m.end():]
            text = "---" + nl + nl.join(body + list(new.values())) + nl + "---" + nl + rest
        else:
            text = "---" + nl + nl.join(own) + nl + "---" + nl + nl + text.lstrip("\r\n")
        if path.is_symlink() or not inside(path, base):
            refused.append(page)
            continue
        try:
            path.write_bytes(text.encode("utf-8"))  # bytes: keep the page's own line endings
        except OSError as e:
            refused.append(page)
            print(f"fieldmanual stamp: could not write {esc(page)}: {e.strerror or e}", file=sys.stderr)
    note = ""
    if commit != "none" and head and commit != head:
        note = f" (where this branch left the default branch; HEAD is {head[:10]})"
    if skipped:
        say("not ours, skipped: " + ", ".join(skipped) + " (no stamp; name a page to stamp it)")
    if refused:
        # a sandbox that lets the shell read the repo but not write to it: the
        # values are still the script's, so the pages can take them by hand
        say(f"stamped {len(pages) - len(refused)} of {len(pages)} pages under {docs}/ at {commit[:10]}{note}")
        say("could not write " + ", ".join(refused) + ". Add the lines below, exactly, to the frontmatter "
            "of each page named (replacing any checked_ lines already there):")
        for page in refused:
            say(f"\n{page}:")
            print("\n".join(page_lines[page]))
        print()
        return 3
    say(f"stamped {len(pages)} pages under {docs}/ at {commit[:10]}{note}")
    return 0


# ---------- cli ----------

def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv or argv[0].startswith("-") and argv[0] not in ("-h", "--help"):
        argv = ["check"] + argv
    ap = argparse.ArgumentParser(prog="fieldmanual", description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("survey", "check", "drift", "stamp"):
        sp = sub.add_parser(name)
        sp.add_argument("--root", default=".", help="the folder doc paths are relative to (default: here)")
        sp.add_argument("--docs", default=None,
                        help=f"docs folder inside the repo (default: {DEFAULT_DOCS}, or wherever a stamped "
                             "README.md is)")
        if name != "stamp":
            sp.add_argument("--json", action="store_true")
        if name == "check":
            sp.add_argument("--max-behind", type=int, default=None,
                            help="fail when more than N commits have touched what a page names since it was "
                                 "checked, or when that cannot be told")
            sp.add_argument("--strict", action="store_true",
                            help="fail on a pointer the checker cannot check, too")
        if name in ("drift", "stamp"):
            sp.add_argument("pages", nargs="*", help="only these pages (paths inside the docs folder)")
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"fieldmanual: {esc(args.root)} is not a directory", file=sys.stderr)
        return 2
    try:
        if args.cmd == "survey":
            result = survey(root, args.docs)
            if args.json:
                print(json.dumps(result, indent=1))
            else:
                print_survey(result)
            return 0
        docs = find_docs_dir(root, args.docs)
        if args.cmd == "stamp":
            return stamp(root, docs, args.pages)
        if args.cmd == "check":
            result = check(root, docs, args.max_behind, args.strict)
            if args.json:
                print(json.dumps(result, indent=1))
            else:
                print_check(result)
            return 1 if result["errors"] else 0
        result = drift(root, docs, args.pages)
        if args.json:
            print(json.dumps(result, indent=1))
        else:
            print_drift(result)
        return 2 if result.get("error") else 0
    except UsageError as e:
        print(f"fieldmanual {args.cmd}: {esc(e)}", file=sys.stderr)
        return 2
    except (OSError, UnicodeError) as e:
        print(f"fieldmanual {args.cmd}: {esc(e)}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
