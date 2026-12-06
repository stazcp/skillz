#!/usr/bin/env python3
"""fieldmanual: survey a codebase, and keep its internal docs honest.

    fieldmanual.py survey [--root DIR] [--json]
    fieldmanual.py check  [--root DIR] [--docs DIR] [--max-behind N] [--json]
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
        secret-shaped string or a value from a local env file.
        Exit 1 on an error.
drift   per page, what changed in the code it names since the commit the
        page was checked against; and, since the index was checked, what is
        new that no page names.
stamp   record the commit and date a page was checked against, in its
        frontmatter. All pages, or only the ones named.

Paths in the docs are relative to --root (default: the current directory,
normally the repository root). Python 3.9+, standard library only. git is
optional, but drift needs it.
"""
import argparse
import datetime
import fnmatch
import json
import os
import re
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

FRONT_RE = re.compile(r"\A---[ \t]*\n(.*?)\n---[ \t]*(?:\n|\Z)", re.S)
COMMIT_RE = re.compile(r"(?m)^checked_commit:[ \t]*[\"']?([0-9a-f]{7,40}|none)[\"']?[ \t]*$")
DATE_RE = re.compile(r"(?m)^checked_date:[ \t]*[\"']?(\d{4}-\d{2}-\d{2})[\"']?[ \t]*$")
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

def run_git(root, *args):
    """Return stdout of a git command, or None when git or the repo is missing."""
    try:
        p = subprocess.run(["git", "-C", str(root)] + list(args),
                           capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return p.stdout if p.returncode == 0 else None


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
        bits = []
        if isinstance(data.get("scripts"), dict):
            bits.append("scripts: " + ", ".join(list(data["scripts"])[:12]))
        for key in ("main", "module"):
            if isinstance(data.get(key), str):
                bits.append(f"{key}: {data[key]}")
        if data.get("bin"):
            b = data["bin"]
            bits.append("bin: " + (", ".join(b.values()) if isinstance(b, dict) else str(b)))
        if data.get("workspaces"):
            w = data["workspaces"]
            w = w.get("packages", []) if isinstance(w, dict) else w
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


def survey(root):
    root = Path(root)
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
    stamped = find_docs_dir(root, None, quiet=True)
    if stamped and not read_stamp(root, f"{stamped}/README.md")[0]:
        stamped = None
    in_target = [f for f in files if f.startswith(DEFAULT_DOCS + "/")]
    # two or more pages with internal-doc names in one folder: someone already wrote a set
    by_folder = defaultdict(list)
    for f in docs:
        folder, _, name = f.rpartition("/")
        if folder != (stamped or DEFAULT_DOCS) and not f.startswith((stamped or DEFAULT_DOCS) + "/") \
                and INTERNAL_DOC_RE.match(name.rsplit(".", 1)[0]):
            by_folder[folder or "."].append(f)
    existing_sets = {k: v for k, v in by_folder.items() if len(v) >= 2}

    churn = []
    log = run_git(root, "log", "--relative", "--since=12.months", "--name-only", "--pretty=format:", "-n", "2000")
    if log:
        counts = Counter(l for l in log.splitlines() if l and is_source(l) and (root / l).exists())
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
        "target_taken": [] if stamped == DEFAULT_DOCS else in_target[:30],
        "existing_sets": existing_sets,
        "largest": sorted(sizes.items(), key=lambda kv: -kv[1])[:12],
        "most_changed": churn,
        "top_files": top_files[:40],
        "tree": {k: v for k, v in sorted(tree.items())},
        "areas": suggest_areas(source),
    }


def print_survey(s):
    p = print
    p(f"# survey: {s['root']}")
    p(f"files: {s['files']} ({s['source_files']} source, {s['source_bytes'] // 1024} KB of source)")
    p(f"size class: {s['size_class']} -> {s['plan']}")
    p("languages: " + ", ".join(f"{e} {n}" for e, n in s["languages"]))
    if s["fieldmanual_docs"]:
        p(f"fieldmanual docs already here: {s['fieldmanual_docs']}/ (update them; do not start again)")
    if s["target_taken"]:
        p(f"{DEFAULT_DOCS}/ already holds files this skill did not write (ask before touching them): "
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


def parse_span(text):
    """Split a code span into (path, symbol), or None when it cannot be a path."""
    text = text.strip().rstrip(".,:;")
    if text.startswith("./"):
        text = text[2:]
    if not text or SKIP_SPAN.search(text) or text.startswith(".."):
        return None
    if re.search(r"[()\[\]]", text) and "/" not in text:
        return None  # a call or an index, not a route folder like app/(shop)/[id]/
    path, _, symbol = text.partition("#")
    path = LINE_SUFFIX.sub("", path)
    if not path or path.startswith("#"):
        return None
    return path, symbol or None


def looks_like_path(path, root_entries):
    """True when a span that does not exist was still clearly meant as a path."""
    if "/" not in path:
        return False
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
        return Path(given).as_posix().rstrip("/")
    if (root / DEFAULT_DOCS / "README.md").exists():
        return DEFAULT_DOCS
    for f in list_files(root):
        if f.endswith("/README.md") and f.count("/") <= 4:
            if parse_stamp((read_text(root / f, 200_000) or "")[:2000])[0]:
                return f.rsplit("/", 1)[0]
    return None if quiet else DEFAULT_DOCS


def read_stamp(root, page):
    return parse_stamp((read_text(Path(root) / page, 400_000) or "")[:4000])


def doc_files(root, docs):
    base = Path(root) / docs
    if not base.is_dir():
        return []
    return sorted(p.relative_to(root).as_posix() for p in base.rglob("*.md"))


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
    """(exists, target Path) for a ref. Links resolve from the doc's own folder."""
    root = Path(root)
    if ref.kind == "link":
        base = (root / ref.doc).parent
        target = (base / ref.path) if not ref.path.startswith("/") else root / ref.path.lstrip("/")
        return target.exists(), target
    if "*" in ref.path:
        hit = any(True for _ in root.glob(ref.path))
        return hit, root / ref.path
    target = root / ref.path
    return target.exists(), target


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


def check(root, docs, max_behind=None):
    root = Path(root)
    errors, warnings, info = [], [], []
    base = root / docs
    if not base.is_dir():
        errors.append((docs, 0, "docs folder not found"))
        return {"errors": errors, "warnings": warnings, "info": info, "checked": 0}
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
        if ref.kind == "link":
            checked += 1
            if not exists:
                errors.append((*where, f"broken link ({ref.raw})"))
            continue
        if exists or looks_like_path(ref.path, root_entries):
            grounded_lines.add(where)
        if exists:
            checked += 1
            if ref.symbol and target.is_file() and target.suffix.lower() not in (".md", ".mdx"):
                if target not in file_cache:
                    file_cache[target] = read_text(target)
                body = file_cache[target]
                if body is not None and not re.search(
                        r"(?<![A-Za-z0-9_])" + re.escape(ref.symbol) + r"(?![A-Za-z0-9_])", body):
                    errors.append((*where, f"`{ref.path}` no longer contains `{ref.symbol}`"))
        elif not planned and looks_like_path(ref.path, root_entries):
            checked += 1
            errors.append((*where, f"missing path `{ref.path}`"))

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
    named = defaultdict(set)
    for ref in refs:
        if ref.kind == "span" and "*" not in ref.path and (root / ref.path).exists():
            named[ref.doc].add(ref.path.rstrip("/"))
    pages = []
    for doc in doc_files(root, docs):
        sha, date = read_stamp(root, doc)
        page = {"page": doc, "commit": sha, "date": date, "behind": None}
        pages.append(page)
        if not sha:
            errors.append((doc, 0, "no stamp: the frontmatter must give checked_commit and checked_date"))
            continue
        if not in_git or sha == "none":
            continue
        if run_git(root, "cat-file", "-e", sha + "^{commit}") is None:
            warnings.append((doc, 0, f"checked_commit {sha[:10]} is not in this clone (squashed away, or a "
                                     "shallow clone); drift falls back to the date"))
            continue
        specs = [":(literal)" + p for p in sorted(named.get(doc, ()))[:300]]
        if specs:
            n = run_git(root, "rev-list", "--count", f"{sha}..HEAD", "--", *specs)
            page["behind"] = int(n.strip()) if n and n.strip().isdigit() else None
        else:
            page["behind"] = 0
        if max_behind is not None and (page["behind"] or 0) > max_behind:
            errors.append((doc, 0, f"{page['behind']} commits have touched what this page names since it "
                                   f"was checked (limit {max_behind}); run the update"))
    return {"errors": errors, "warnings": warnings, "info": info, "checked": checked,
            "pages": pages, "docs": docs}


def print_check(r):
    for level, rows in (("ERROR", r["errors"]), ("WARN ", r["warnings"])):
        for doc, line, msg in rows:
            print(f"{level} {doc}{':' + str(line) if line else ''}  {msg}")
    for line in r["info"]:
        print(f"info  {line}")
    stale = [p for p in r.get("pages", []) if p.get("behind")]
    age = ""
    if stale:
        worst = max(stale, key=lambda p: p["behind"])
        age = (f"; {len(stale)} pages name code changed since they were checked, most: "
               f"{worst['page']} ({worst['behind']} commits since {worst['date']})")
    print(f"fieldmanual check: {len(r['errors'])} errors, {len(r['warnings'])} warnings, "
          f"{r['checked']} paths and links checked in {len(r.get('pages', []))} pages{age}")


# ---------- drift ----------

def changes_since(root, sha, date):
    """({path: status}, basis) for the working tree against a stamp."""
    changes = {}
    have = sha not in (None, "none") and run_git(root, "cat-file", "-e", sha + "^{commit}") is not None
    if have:
        basis = f"commit {sha[:10]}"
        out = run_git(root, "diff", "--relative", "--name-status", "-M", sha) or ""
        for line in out.splitlines():
            parts = line.split("\t")
            if len(parts) >= 3 and parts[0].startswith("R"):
                changes[parts[1]] = "D"
                changes[parts[2]] = "A"
            elif len(parts) >= 2:
                changes[parts[1]] = parts[0][0]
    else:
        basis = f"date {date} (its commit is not in this clone)"
        out = run_git(root, "log", "--relative", f"--since={date} 00:00", "--name-only", "--pretty=format:") or ""
        for f in set(l for l in out.splitlines() if l):
            changes[f] = "M" if (Path(root) / f).exists() else "D"
    for f in (run_git(root, "ls-files", "-o", "--exclude-standard") or "").splitlines():
        if f:
            changes.setdefault(f, "A")
    return changes, basis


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

    def since(page):
        sha, date = read_stamp(root, page)
        if not sha:
            return None, None
        if (sha, date) not in cache:
            changes, basis = changes_since(root, sha, date)
            cache[(sha, date)] = (relevant(changes), basis)
        return cache[(sha, date)]

    report, unstamped = [], []
    for page in pages:
        if wanted and page not in wanted:
            continue
        changes, basis = since(page)
        if changes is None:
            unstamped.append(page)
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
        if gone or changed or covered:
            report.append({"page": page, "basis": basis, "gone": gone, "changed": changed,
                           "covered": covered.most_common(8)})

    result = {"docs": docs, "pages": report, "unstamped": unstamped,
              "checked_pages": len(wanted) if wanted else len(pages)}
    if not wanted:
        changes, basis = since(index)
        if changes is None:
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
        print("fieldmanual drift: " + d["error"])
        return

    def section(title, rows, fmt, n=40, level="##"):
        if not rows:
            return
        print(f"\n{level} {title}")
        shown, more = clip(rows, n)
        for row in shown:
            print("- " + fmt(row))
        if more:
            print(f"- ... and {more} more")

    if "basis" in d:
        print(f"# drift: {d['changed']} files changed since the index was checked ({d['basis']}); "
              f"{d['source_changed']} are source, about {d['share']}% of it")
        if d["regenerate"]:
            print("more than half the source changed: a fresh generation is cheaper than an update; ask first")
    if not d["pages"]:
        print(f"\nno page names code that changed since it was checked ({d['checked_pages']} pages)")
    for page in d["pages"]:
        print(f"\n## {page['page']} (since {page['basis']})")
        for row in page["gone"]:
            print(f"- GONE     {row['path']}  (line {row['lines']}): fix the line")
        for row in page["changed"]:
            print(f"- CHANGED  {row['path']}  (line {row['lines']}): re-read, then confirm or correct")
        for folder, n in page["covered"]:
            print(f"- {n} other files changed inside {folder}: skim for anything the page should say")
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
    root = Path(root)
    pages = doc_files(root, docs)
    if only:
        wanted = {o if o.startswith(docs + "/") else f"{docs}/{o}" for o in only}
        missing = sorted(wanted - set(pages))
        if missing:
            print("fieldmanual stamp: no such page: " + ", ".join(missing), file=sys.stderr)
            return 1
        pages = [p for p in pages if p in wanted]
    if not pages:
        print(f"fieldmanual stamp: no pages under {docs}/", file=sys.stderr)
        return 1
    commit = stamp_commit(root)
    lines = [f"checked_commit: {commit}", f"checked_date: {datetime.date.today().isoformat()}"]
    refused = []
    for page in pages:
        path = root / page
        text = path.read_text(encoding="utf-8")
        m = FRONT_RE.match(text)
        if m:
            new = {l.split(":", 1)[0]: l for l in lines}
            body = []
            for l in m.group(1).splitlines():
                key = l.split(":", 1)[0]
                if key in new:
                    l = new.pop(key)
                elif re.match(r"checked_(commit|date):", l):
                    continue  # a second copy of a key already replaced
                body.append(l)
            text = "---\n" + "\n".join(list(new.values()) + body) + "\n---\n" + text[m.end():]
        else:
            text = "---\n" + "\n".join(lines) + "\n---\n\n" + text.lstrip("\n")
        try:
            path.write_text(text, encoding="utf-8")
        except OSError as e:
            refused.append(page)
            print(f"fieldmanual stamp: could not write {page}: {e.strerror or e}", file=sys.stderr)
    head = (run_git(root, "rev-parse", "HEAD") or "").strip()
    note = ""
    if commit != "none" and head and commit != head:
        note = f" (where this branch left the default branch; HEAD is {head[:10]})"
    dirty = run_git(root, "status", "--porcelain", "--", ".", f":(exclude){docs}")
    if dirty and dirty.strip():
        note += "; the working tree has uncommitted code changes the stamp does not cover"
    if refused:
        # a sandbox that lets the shell read the repo but not write to it: the
        # values are still the script's, so the pages can take them by hand
        print(f"stamped {len(pages) - len(refused)} of {len(pages)} pages under {docs}/ at {commit[:10]}{note}")
        print("could not write " + ", ".join(refused) + ". Add these two lines, exactly, to the "
              "frontmatter of each (replacing any checked_commit / checked_date already there):\n")
        print("\n".join(lines) + "\n")
        return 3
    print(f"stamped {len(pages)} pages under {docs}/ at {commit[:10]}{note}")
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
        if name != "survey":
            sp.add_argument("--docs", default=None,
                            help=f"docs folder (default: {DEFAULT_DOCS}, or wherever a stamped README.md is)")
        if name != "stamp":
            sp.add_argument("--json", action="store_true")
        if name == "check":
            sp.add_argument("--max-behind", type=int, default=None,
                            help="fail when more than N commits have touched what a page names since it was checked")
        if name in ("drift", "stamp"):
            sp.add_argument("pages", nargs="*", help="only these pages (paths inside the docs folder)")
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"fieldmanual: {args.root} is not a directory", file=sys.stderr)
        return 2
    if args.cmd == "survey":
        result = survey(root)
        if args.json:
            print(json.dumps(result, indent=1))
        else:
            print_survey(result)
        return 0
    docs = find_docs_dir(root, args.docs)
    if args.cmd == "stamp":
        return stamp(root, docs, args.pages)
    if args.cmd == "check":
        result = check(root, docs, args.max_behind)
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


if __name__ == "__main__":
    sys.exit(main())
