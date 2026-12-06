"""Tests for fieldmanual.py against throwaway projects in a temp dir.

    python3 -m unittest discover -s plugins/fieldmanual/tests

Each test builds a small invented "parcel tracker" project, writes a docs set
under docs/internal, and runs the script either as an imported module (for
the result dicts) or as a subprocess (for exit codes and printed output).
Fixture repos use a throwaway git config so the user's own config never
leaks in.
"""
import contextlib
import datetime
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
SCRIPT = HERE.parent / "skills" / "fieldmanual" / "scripts" / "fieldmanual.py"
_spec = importlib.util.spec_from_file_location("fieldmanual", SCRIPT)
fm = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(fm)

GIT = ["git", "-c", "user.name=test", "-c", "user.email=test@example.invalid",
       "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main"]
DOCS = "docs/internal"
NONE_STAMP = ("none", "2026-01-01")
FAKE_SHA = "0123abcd" * 5
# Lines a stamped page spends before its body: ---, commit, date, ---, blank.
OFFSET = 5
PAGES = ("README.md", "architecture.md", "structure.md")
AGENTS_BLOCK = ("# Agents\n\n" + fm.BLOCK_START + "\nRead `docs/internal/README.md` first.\n"
                + fm.BLOCK_END + "\n")

APP_JS = """export function startServer(port) {
  return listen(port);
}

export function track(id) {
  return lookup(id);
}
"""
LEGACY_JS = "".join(f"export const rate{i} = {i} * 3; // legacy parcel rate table\n" for i in range(30))


def front(stamp=NONE_STAMP, extra=""):
    """Frontmatter for a page: extra keys, then the stamp (or none)."""
    keys = extra
    if stamp:
        keys += f"checked_commit: {stamp[0]}\nchecked_date: {stamp[1]}\n"
    return f"---\n{keys}---\n\n" if keys else ""


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="fieldmanual-test-")).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.root = self.tmp / "parcels"
        self.root.mkdir()
        (self.tmp / "gitconfig").write_text("")
        self.env = dict(os.environ)
        self.env.update({
            "GIT_CONFIG_GLOBAL": str(self.tmp / "gitconfig"), "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CEILING_DIRECTORIES": str(self.tmp),
        })
        patcher = mock.patch.dict(os.environ, self.env)
        patcher.start()
        self.addCleanup(patcher.stop)

    # ---- helpers ----
    def write(self, rel, text, root=None):
        p = (root or self.root) / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
        return p

    def page(self, name, body, stamp=NONE_STAMP, extra="", root=None):
        """A docs page with frontmatter holding its stamp."""
        return self.write(f"{DOCS}/{name}", front(stamp, extra) + body, root=root)

    def git(self, *args, cwd=None):
        p = subprocess.run(GIT + list(args), cwd=cwd or self.root, capture_output=True,
                           text=True, env=self.env)
        if p.returncode != 0:
            raise AssertionError(f"git {' '.join(args)} failed: {p.stderr}")
        return p.stdout.strip()

    def init_repo(self, cwd=None):
        self.git("init", "-q", cwd=cwd)

    def commit(self, msg="change", cwd=None):
        self.git("add", "-A", cwd=cwd)
        self.git("commit", "-q", "-m", msg, cwd=cwd)
        return self.git("rev-parse", "HEAD", cwd=cwd)

    def project(self):
        self.write("src/app.js", APP_JS)
        self.write("src/parcels/track.js", "export const track = () => 1;\n")
        self.write("package.json", json.dumps({"name": "parcel-tracker", "scripts": {
            "dev": "node src/app.js", "build": "node build.js", "test": "node test.js"}}))

    def docs(self, arch="# Architecture\n\nEntry is `src/app.js`.\n",
             structure="# Structure\n\nCode lives in `src/`.\n",
             readme="# Parcel tracker docs\n", stamp=NONE_STAMP, agents=AGENTS_BLOCK,
             skip=()):
        files = {"README.md": readme, "architecture.md": arch, "structure.md": structure}
        for name, text in files.items():
            if name not in skip:
                self.page(name, text, stamp=stamp)
        if agents is not None:
            self.write("AGENTS.md", agents)

    def check(self, **kw):
        return fm.check(self.root, DOCS, **kw)

    def run_cli(self, *args, cwd=None):
        return subprocess.run([sys.executable, str(SCRIPT), *args], cwd=cwd or self.root,
                              capture_output=True, text=True, env=self.env)

    @staticmethod
    def msgs(rows):
        return [f"{d}:{l} {m}" for d, l, m in rows]

    @staticmethod
    def quiet(fn, *args):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return fn(*args)


# ---------- stamps in frontmatter ----------

class ParseStampTest(unittest.TestCase):
    def test_reads_commit_and_date_from_frontmatter(self):
        text = "---\ntitle: Widgets\nchecked_commit: abc1234\nchecked_date: 2026-03-04\n---\n# Widgets\n"
        self.assertEqual(fm.parse_stamp(text), ("abc1234", "2026-03-04"))

    def test_quoted_values_and_none_commit(self):
        text = "---\nchecked_commit: \"none\"\nchecked_date: '2026-03-04'\n---\n"
        self.assertEqual(fm.parse_stamp(text), ("none", "2026-03-04"))

    def test_needs_both_keys_and_frontmatter_at_the_top(self):
        for text in ("---\nchecked_commit: abc1234\n---\n",
                     "---\nchecked_date: 2026-03-04\n---\n",
                     "# Widgets\n---\nchecked_commit: abc1234\nchecked_date: 2026-03-04\n---\n",
                     "# Widgets\n", ""):
            with self.subTest(text=text):
                self.assertEqual(fm.parse_stamp(text), (None, None))


# ---------- check ----------

class CheckTest(Base):
    def setUp(self):
        super().setUp()
        self.project()

    def arch(self, body):
        self.docs(arch="# Architecture\n\n" + body + "\n")
        return self.check()

    def test_existing_file_and_folder_pass(self):
        r = self.arch("Entry is `src/app.js`; tracking code is in `src/parcels/` and `src/parcels`.")
        self.assertEqual(r["errors"], [])
        self.assertGreaterEqual(r["checked"], 3)

    def test_missing_file_is_error_with_doc_and_line(self):
        r = self.arch("The old entry was `src/gone.js`.")
        self.assertEqual(len(r["errors"]), 1)
        doc, line, msg = r["errors"][0]
        self.assertEqual((doc, line), (f"{DOCS}/architecture.md", OFFSET + 3))
        self.assertIn("src/gone.js", msg)

    def test_missing_folder_with_trailing_slash_is_error_even_with_unknown_first_segment(self):
        r = self.arch("Nightly jobs live in `jobs/nightly/`.")
        self.assertEqual(len(r["errors"]), 1, r["errors"])
        self.assertIn("jobs/nightly/", r["errors"][0][2])

    def test_spans_that_are_not_paths_are_ignored(self):
        spans = ["npm run dev", "GET /api/items", "application/json", "@scope/pkg",
                 "origin/main", "https://example.com/x", "fn()", "widgets"]
        r = self.arch("\n".join(f"- `{s}`" for s in spans))
        self.assertEqual(r["errors"], [])

    def test_symbol_present_passes(self):
        r = self.arch("Boot happens in `src/app.js#startServer`.")
        self.assertEqual(r["errors"], [])

    def test_symbol_missing_is_error(self):
        r = self.arch("Boot happens in `src/app.js#stopServer`.")
        self.assertEqual(len(r["errors"]), 1)
        self.assertIn("stopServer", r["errors"][0][2])

    def test_symbol_does_not_match_inside_a_longer_identifier(self):
        r = self.arch("Boot happens in `src/app.js#start`.")  # file only has startServer
        self.assertEqual(len(r["errors"]), 1, r["errors"])
        self.assertIn("`start`", r["errors"][0][2])

    def test_line_suffix_is_tolerated(self):
        r = self.arch("See `src/app.js:5` and `src/app.js:1-3`.")
        self.assertEqual(r["errors"], [])

    def test_route_style_folders_are_checked_as_paths(self):
        self.write("app/(shop)/[id]/page.tsx", "export default function Page() {}\n")
        r = self.arch("Item page: `app/(shop)/[id]/page.tsx`.\nOld page: `app/(shop)/[slug]/page.tsx`.")
        self.assertEqual(len(r["errors"]), 1, r["errors"])
        self.assertIn("[slug]", r["errors"][0][2])

    def test_glob_span_passes_with_match_and_errors_without(self):
        r = self.arch("All entry code: `src/*.js`.\nNo python: `src/*.py`.")
        self.assertEqual(len(r["errors"]), 1, r["errors"])
        self.assertIn("src/*.py", r["errors"][0][2])

    def test_glob_under_a_folder_the_repo_lacks_is_not_a_claim(self):
        # a pattern for run-time files kept elsewhere, not a path in this repo
        r = self.arch("Each run writes `runs/job-*.meta.json` under the data folder.")
        self.assertEqual(r["errors"], [], r["errors"])

    def test_relative_links_resolve_from_doc_folder(self):
        r = self.arch("[app](../../src/app.js), [layout](structure.md#layout), "
                      "[site](https://example.com/widgets), [top](#top)\n"
                      "[old](../../src/old.js)")
        self.assertEqual(len(r["errors"]), 1, r["errors"])
        doc, line, msg = r["errors"][0]
        self.assertEqual((doc, line), (f"{DOCS}/architecture.md", OFFSET + 4))
        self.assertIn("broken link", msg)

    def test_fenced_code_is_not_checked(self):
        r = self.arch("```sh\ncat src/gone.js `src/gone.js`\n```")
        self.assertEqual(r["errors"], [])

    def test_frontmatter_lines_are_not_scanned_for_paths(self):
        self.docs()
        self.page("architecture.md", "# Architecture\n\nEntry is `src/app.js`.\n",
                  extra="summary: once lived in `src/gone.js`, see [old](../../src/old.js)\n")
        self.assertEqual(self.check()["errors"], [])

    def test_planned_paths_that_do_not_exist_are_not_errors(self):
        self.docs()
        self.page("planned.md", "# Planned\n\nAn importer at `src/importer/csv.js`.\n")
        self.assertEqual(self.check()["errors"], [])

    def test_missing_readme_is_error(self):
        self.docs(skip=("README.md",))
        errs = [e for e in self.msgs(self.check()["errors"]) if e.startswith(DOCS)]
        self.assertEqual(errs, [f"{DOCS}/README.md:0 expected doc is missing"])

    def test_only_readme_is_required(self):
        self.docs(skip=("architecture.md", "structure.md"))
        self.assertEqual(self.check()["errors"], [])

    def test_every_page_without_a_stamp_is_error(self):
        self.docs()
        self.write(f"{DOCS}/architecture.md", "# Architecture\n\nEntry is `src/app.js`.\n")
        self.page("areas/billing.md", "# Billing\n", stamp=None, extra="title: Billing\n")
        self.page("areas/routing.md", "# Routing\n")
        errs = self.check()["errors"]
        self.assertEqual(sorted(d for d, _, m in errs if "no stamp" in m),
                         [f"{DOCS}/architecture.md", f"{DOCS}/areas/billing.md"], errs)
        self.assertEqual(len(errs), 2, errs)

    def test_page_with_only_one_stamp_key_is_unstamped(self):
        self.docs()
        self.write(f"{DOCS}/structure.md", "---\nchecked_commit: none\n---\n\n# Structure\n")
        errs = self.check()["errors"]
        self.assertEqual([d for d, _, m in errs if "no stamp" in m], [f"{DOCS}/structure.md"], errs)
        self.assertEqual(len(errs), 1, errs)

    def test_secret_shaped_strings_are_errors(self):
        secrets = {
            "AWS access key id": "AK" + "IA" + "QWERTYUIOPASDFGH",
            "private key block": "-----BEGIN " + "RSA PRIVATE" + " KEY-----",
            "URL with a password": "postgres://" + "tracker" + ":" + "h7Lm2pQx9" + "@db.internal/parcels",
        }
        for label, secret in secrets.items():
            with self.subTest(label):
                r = self.arch("Connect with " + secret + " here.")
                errs = [e for e in r["errors"] if "secret-shaped" in e[2]]
                self.assertEqual(len(errs), 1, r["errors"])
                self.assertIn(label, errs[0][2])
                self.assertEqual(errs[0][1], OFFSET + 3)

    def test_placeholder_url_is_not_a_secret(self):
        r = self.arch("Set DATABASE_URL like postgres://user:password@host/parcels.")
        self.assertEqual(r["errors"], [])

    def test_local_env_value_in_doc_is_error_naming_key_not_value(self):
        value = "pt9f3k2m" + "8q7w1x5z"
        self.write(".env", f"PARCEL_API_TOKEN={value}\n")
        self.docs(arch=f"# Architecture\n\nThe token is {value} for now.\n")
        for extra in ((), ("--json",)):
            with self.subTest(extra=extra):
                p = self.run_cli("check", "--root", str(self.root), *extra)
                self.assertEqual(p.returncode, 1, p.stdout + p.stderr)
                self.assertIn("PARCEL_API_TOKEN", p.stdout)
                self.assertNotIn(value, p.stdout)
                self.assertNotIn(value, p.stderr)

    def test_env_example_values_are_not_compared(self):
        value = "ex4mpleVal" + "ue12345"
        self.write(".env.example", f"PARCEL_API_TOKEN={value}\n")
        self.docs(arch=f"# Architecture\n\nA sample token looks like {value}.\n")
        self.assertEqual(self.check()["errors"], [])

    def test_mermaid_unquoted_label_with_parentheses_warns(self):
        r = self.arch("```mermaid\nflowchart TD\n  A[load (cache)] --> B[\"save (db)\"]\n```")
        warns = [w for w in r["warnings"] if "unquoted label" in w[2]]
        self.assertEqual(len(warns), 1, r["warnings"])
        self.assertIn("load (cache)", warns[0][2])
        self.assertEqual(warns[0][1], OFFSET + 5)

    def test_mermaid_quoted_label_does_not_warn(self):
        r = self.arch("```mermaid\nflowchart TD\n  A[\"load (cache)\"] --> B[save]\n```")
        self.assertEqual([w for w in r["warnings"] if "mermaid" in w[2] or "label" in w[2]], [])

    def test_mermaid_unknown_first_line_warns(self):
        r = self.arch("```mermaid\nflowhcart TD\n  A --> B\n```")
        self.assertTrue(any("diagram type" in w[2] for w in r["warnings"]), r["warnings"])

    def test_warnings_alone_exit_zero(self):
        self.docs(arch="# Architecture\n\n```mermaid\nflowhcart TD\n  A[x (y)] --> B\n```\n")
        p = self.run_cli("check", "--root", str(self.root))
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertIn("WARN", p.stdout)

    def test_agents_block_is_scanned_and_text_outside_is_not(self):
        self.docs(agents="# Agents\n\nOutside: `src/outside_gone.js`.\n" + fm.BLOCK_START
                  + "\nInside: `src/inside_gone.js`.\n" + fm.BLOCK_END + "\nAfter: `src/after_gone.js`.\n")
        errs = self.check()["errors"]
        self.assertEqual([(d, l) for d, l, _ in errs], [("AGENTS.md", 5)], errs)
        self.assertIn("src/inside_gone.js", errs[0][2])

    def test_agents_block_secret_reports_file_line(self):
        key = "AK" + "IA" + "QWERTYUIOPASDFGH"
        self.docs(agents="# Agents\n\nIntro.\n" + fm.BLOCK_START + "\nKey: " + key + "\n" + fm.BLOCK_END + "\n")
        errs = [e for e in self.check()["errors"] if "secret-shaped" in e[2]]
        self.assertEqual([(d, l) for d, l, _ in errs], [("AGENTS.md", 5)])

    def test_no_agent_file_with_block_warns(self):
        self.docs(agents="# Agents\n\nNo block here.\n")
        r = self.check()
        self.assertTrue(any("fieldmanual block not found" in w[2] for w in r["warnings"]), r["warnings"])
        self.assertEqual(r["errors"], [])

    def test_max_behind_counts_only_commits_touching_what_each_page_names(self):
        self.init_repo()
        self.write("lib/misc.js", "export const misc = 1;\n")
        self.docs(structure="# Structure\n\nHelpers live in `lib/`.\n")
        head = self.commit("init")
        self.docs(structure="# Structure\n\nHelpers live in `lib/`.\n", stamp=(head, "2026-01-01"))
        self.commit("stamp")
        for i in range(3):
            self.write("src/app.js", APP_JS + f"// change {i}\n")
            self.commit(f"change {i}")
        self.write("lib/misc.js", "export const misc = 2;\n")
        self.commit("unrelated to the architecture page")

        r = self.check(max_behind=2)
        behind = {p["page"]: p["behind"] for p in r["pages"]}
        self.assertEqual(behind, {f"{DOCS}/README.md": 0, f"{DOCS}/architecture.md": 3,
                                  f"{DOCS}/structure.md": 1})
        for p in r["pages"]:
            self.assertEqual((p["commit"], p["date"]), (head, "2026-01-01"))
        self.assertEqual([(d, m[:2]) for d, _, m in r["errors"]], [(f"{DOCS}/architecture.md", "3 ")],
                         r["errors"])
        self.assertIn("limit 2", r["errors"][0][2])
        self.assertEqual(self.check(max_behind=3)["errors"], [])
        self.assertEqual(len(self.check(max_behind=0)["errors"]), 2)

    def test_unknown_stamped_commit_warns_and_fails_under_max_behind(self):
        self.init_repo()
        self.docs(stamp=(FAKE_SHA, "2026-01-01"))
        self.commit("init")
        r = self.check()
        self.assertEqual(r["errors"], [])
        warned = sorted(d for d, _, m in r["warnings"] if "not in this clone" in m)
        self.assertEqual(warned, [f"{DOCS}/README.md", f"{DOCS}/architecture.md", f"{DOCS}/structure.md"])
        failed = sorted(d for d, _, m in self.check(max_behind=0)["errors"] if "cannot tell" in m)
        self.assertEqual(failed, warned)

    def test_no_subcommand_runs_check_and_exits_1_on_error(self):
        self.docs(arch="# Architecture\n\nSee `src/gone.js`.\n")
        p = self.run_cli()
        self.assertEqual(p.returncode, 1, p.stdout + p.stderr)
        self.assertIn("ERROR", p.stdout)
        self.assertIn("fieldmanual check: 1 errors", p.stdout)

    def test_clean_docs_exit_0(self):
        self.docs()
        p = self.run_cli()
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertIn("fieldmanual check: 0 errors", p.stdout)


# ---------- drift ----------

DRIFT_ARCH = """# Architecture

Entry: `src/app.js`.
Old helper: `src/old.js`.
Legacy rates: `src/legacy.js`.
Parcel code lives in `src/parcels/`.
"""


class DriftTest(Base):
    def build(self, stamp_commit=True, root=None, docs=DOCS):
        """A repo stamped at one commit, then a second commit that changes code and docs."""
        root = root or self.root
        top = self.root

        def put(rel, text):
            p = root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text)

        self.init_repo(cwd=top)
        put("src/app.js", APP_JS)
        put("src/old.js", "export const old = 1;\n")
        put("src/legacy.js", LEGACY_JS)
        put("src/parcels/track.js", "export const track = 1;\n")
        put("src/parcels/rate.js", "export const rate = 1;\n")
        put("lib/misc.js", "export const misc = 1;\n")
        put("package.json", json.dumps({"name": "parcel-tracker", "scripts": {"dev": "node src/app.js"}}))
        pages = {"README.md": "# Parcel tracker docs\n", "architecture.md": DRIFT_ARCH,
                 "structure.md": "# Structure\n\nSee `package.json`.\n"}
        stamp = None if stamp_commit else (FAKE_SHA, "2000-01-01")
        for name, body in pages.items():
            put(f"{docs}/{name}", front(stamp) + body)
        self.commit("init", cwd=top)
        if stamp_commit:
            self.assertEqual(self.quiet(fm.stamp, root, docs, list(pages)), 0)
            self.commit("stamp", cwd=top)

        put("src/app.js", APP_JS + "// tracked\n")
        (root / "src/old.js").unlink()
        (root / "src/legacy.js").rename(root / "src/legacy_rates.js")
        put("src/importer.js", "export const importer = 1;\n")
        put("src/parcels/rate.js", "export const rate = 2;\n")
        put("lib/misc.js", "export const misc = 2;\n")
        put("package.json", json.dumps({"name": "parcel-tracker", "scripts": {"dev": "node src/app.js",
                                                                             "lint": "eslint ."}}))
        arch = root / docs / "architecture.md"
        arch.write_text(arch.read_text() + "\nMore notes.\n")
        self.commit("work", cwd=top)
        return fm.drift(root, docs)

    def line_of(self, rel, needle, root=None):
        lines = ((root or self.root) / rel).read_text().splitlines()
        return str(next(i for i, l in enumerate(lines, 1) if needle in l))

    @staticmethod
    def page_of(d, name):
        return next((p for p in d["pages"] if p["page"] == f"{DOCS}/{name}"), None)

    def test_modified_named_file_is_changed_on_its_page_with_line(self):
        d = self.build()
        arch = self.page_of(d, "architecture.md")
        changed = {r["path"]: r for r in arch["changed"]}
        self.assertIn("src/app.js", changed, d)
        self.assertEqual(changed["src/app.js"]["status"], "M")
        self.assertEqual(changed["src/app.js"]["lines"], self.line_of(f"{DOCS}/architecture.md", "Entry:"))
        self.assertTrue(arch["basis"].startswith("commit "), arch["basis"])

    def test_deleted_named_file_is_gone(self):
        d = self.build()
        gone = {g["path"]: g["lines"] for g in self.page_of(d, "architecture.md")["gone"]}
        self.assertEqual(gone.get("src/old.js"), self.line_of(f"{DOCS}/architecture.md", "Old helper"), gone)

    def test_renamed_named_file_shows_old_path_as_gone(self):
        d = self.build()
        self.assertIn("src/legacy.js", [g["path"] for g in self.page_of(d, "architecture.md")["gone"]], d)
        self.assertIn("src/legacy_rates.js", [n["path"] for n in d["new"]], d["new"])

    def test_new_source_file_is_new(self):
        d = self.build()
        self.assertIn({"path": "src/importer.js", "inside": None}, d["new"])

    def test_modified_file_under_named_folder_is_covered(self):
        d = self.build()
        self.assertEqual(self.page_of(d, "architecture.md")["covered"], [("src/parcels/", 1)])

    def test_modified_file_nothing_names_is_uncovered(self):
        d = self.build()
        self.assertEqual(d["uncovered"], ["lib/misc.js"])

    def test_changed_manifest_is_always_rechecked(self):
        d = self.build()
        self.assertIn("package.json", d["always_recheck"])
        structure = self.page_of(d, "structure.md")
        self.assertEqual([r["path"] for r in structure["changed"]], ["package.json"], d)

    def test_index_level_keys_are_present(self):
        d = self.build()
        for key in ("basis", "changed", "source_changed", "share", "regenerate", "new",
                    "uncovered", "always_recheck", "unstamped"):
            self.assertIn(key, d)
        self.assertEqual(d["unstamped"], [])
        self.assertNotIn("error", d)

    def test_docs_folder_is_excluded(self):
        d = self.build()
        listed = [n["path"] for n in d["new"]] + d["uncovered"] + d["always_recheck"]
        for page in d["pages"]:
            listed += [r["path"] for r in page["changed"]] + [g["path"] for g in page["gone"]]
            listed += [c for c, _ in page["covered"]]
        self.assertFalse([p for p in listed if p.startswith("docs/")], listed)

    def test_unknown_stamped_commit_is_cannot_tell_never_current(self):
        # a date is no stand-in: a commit merged later can be older than the stamp
        d = self.build(stamp_commit=False)
        self.assertNotIn("basis", d)
        self.assertEqual(d["cannot_tell"], sorted(f"{DOCS}/{n}" for n in PAGES))
        self.assertEqual(d["pages"], [])
        p = self.run_cli("drift", "--root", str(self.root))
        self.assertIn("cannot tell", p.stdout)
        self.assertNotIn("no page names code that changed", p.stdout)

    def test_pages_with_different_stamps_each_diff_from_their_own_commit(self):
        self.init_repo()
        self.project()
        body = "# {}\n\nEntry `src/app.js`, tracking `src/parcels/track.js`.\n"
        self.docs(arch=body.format("Architecture"), structure=body.format("Structure"), stamp=None)
        first = self.commit("init")
        self.quiet(fm.stamp, self.root, DOCS, list(PAGES))
        self.commit("stamp all")
        self.write("src/app.js", APP_JS + "// tracked\n")
        second = self.commit("app change")
        self.assertEqual(self.quiet(fm.stamp, self.root, DOCS, ["architecture.md"]), 0)
        self.commit("restamp architecture")
        self.write("src/parcels/track.js", "export const track = () => 2;\n")
        self.commit("track change")

        d = fm.drift(self.root, DOCS)
        arch, structure = self.page_of(d, "architecture.md"), self.page_of(d, "structure.md")
        self.assertEqual(arch["basis"], f"commit {second[:10]}")
        self.assertEqual(structure["basis"], f"commit {first[:10]}")
        self.assertEqual([r["path"] for r in arch["changed"]], ["src/parcels/track.js"])
        self.assertEqual([r["path"] for r in structure["changed"]], ["src/app.js", "src/parcels/track.js"])
        self.assertEqual(d["basis"], f"commit {first[:10]}")  # the index was stamped first

    def test_page_filter_limits_report_and_omits_index_keys(self):
        self.build()
        for name in ("architecture.md", f"{DOCS}/architecture.md"):
            with self.subTest(name=name):
                d = fm.drift(self.root, DOCS, [name])
                self.assertEqual([p["page"] for p in d["pages"]], [f"{DOCS}/architecture.md"])
                self.assertEqual(d["checked_pages"], 1)
                for key in ("new", "uncovered", "always_recheck", "basis", "share", "regenerate"):
                    self.assertNotIn(key, d)
                self.assertNotIn("error", d)
        p = self.run_cli("drift", "--root", str(self.root), "--json", "structure.md")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertEqual([x["page"] for x in json.loads(p.stdout)["pages"]], [f"{DOCS}/structure.md"])

    def test_unknown_page_is_error_and_exit_2(self):
        self.build()
        self.assertIn("no such page", fm.drift(self.root, DOCS, ["widgets.md"])["error"])
        p = self.run_cli("drift", "--root", str(self.root), "widgets.md")
        self.assertEqual(p.returncode, 2, p.stdout + p.stderr)
        self.assertIn("no such page", p.stdout)

    def test_unstamped_page_is_listed(self):
        self.init_repo()
        self.project()
        self.docs()
        self.write(f"{DOCS}/structure.md", "# Structure\n\nCode lives in `src/`.\n")
        self.commit("init")
        d = fm.drift(self.root, DOCS)
        self.assertEqual(d["unstamped"], [f"{DOCS}/structure.md"])
        self.assertNotIn("error", d)

    def test_index_without_stamp_is_error_and_exit_2(self):
        self.init_repo()
        self.project()
        self.docs()
        self.page("README.md", "# Parcel tracker docs\n", stamp=None)
        self.commit("init")
        self.assertIn("no stamp", fm.drift(self.root, DOCS)["error"])
        p = self.run_cli("drift", "--root", str(self.root))
        self.assertEqual(p.returncode, 2, p.stdout + p.stderr)
        self.assertIn("has no stamp", p.stdout)

    def test_missing_index_is_error_and_exit_2(self):
        self.init_repo()
        self.project()
        self.docs(skip=("README.md",))
        self.commit("init")
        self.assertIn("no docs index", fm.drift(self.root, DOCS)["error"])
        p = self.run_cli("drift", "--root", str(self.root), "--docs", DOCS)
        self.assertEqual(p.returncode, 2, p.stdout + p.stderr)
        self.assertIn("no docs index", p.stdout)

    def test_root_below_repo_top_matches_doc_paths(self):
        d = self.build(root=self.root / "tracker")
        arch = self.page_of(d, "architecture.md")
        self.assertIn("src/app.js", [r["path"] for r in arch["changed"]], d)
        self.assertEqual(d["uncovered"], ["lib/misc.js"])


# ---------- stamp ----------

class StampTest(Base):
    def setUp(self):
        super().setUp()
        self.init_repo()
        self.project()
        self.today = datetime.date.today().isoformat()

    def stamp(self, *only, root=None):
        return self.quiet(fm.stamp, root or self.root, DOCS, list(only))

    def readme(self, root=None):
        return ((root or self.root) / DOCS / "README.md").read_text()

    def test_adds_frontmatter_when_absent_and_records_head(self):
        self.docs(stamp=None)
        head = self.commit("init")
        self.assertEqual(self.stamp(*PAGES), 0)
        text = self.readme()
        self.assertEqual(fm.parse_stamp(text), (head, self.today))
        self.assertTrue(text.startswith("---\n"), text)
        self.assertTrue(text.endswith("---\n\n# Parcel tracker docs\n"), text)
        for name in ("architecture.md", "structure.md"):
            self.assertEqual(fm.read_stamp(self.root, f"{DOCS}/{name}"), (head, self.today))

    def test_keeps_other_keys_and_never_duplicates_stamp(self):
        self.docs(stamp=None)
        self.write(f"{DOCS}/README.md", "---\ntitle: Parcel docs\nchecked_commit: abc1234\n"
                   "owner: widgets team\nchecked_date: 2020-01-01\n---\n\n# Docs\n\nMore.\n")
        head = self.commit("init")
        for _ in range(2):
            self.assertEqual(self.stamp(*PAGES), 0)
        text = self.readme()
        lines = text.splitlines()
        self.assertEqual(fm.parse_stamp(text), (head, self.today))
        self.assertEqual(sum(l.startswith("checked_commit:") for l in lines), 1, lines)
        self.assertEqual(sum(l.startswith("checked_date:") for l in lines), 1, lines)
        self.assertIn("title: Parcel docs", lines)
        self.assertIn("owner: widgets team", lines)
        self.assertLess(lines.index("title: Parcel docs"), lines.index("owner: widgets team"))
        self.assertEqual(text.count("---\n"), 2, text)
        self.assertTrue(text.endswith("---\n\n# Docs\n\nMore.\n"), text)

    def test_replaces_existing_stamp_keys_in_place(self):
        self.docs(stamp=None)
        original = ["---", "title: Parcel docs", "checked_commit: abc1234", "owner: widgets team",
                    "checked_date: 2020-01-01", "---", "", "# Docs"]
        self.write(f"{DOCS}/README.md", "\n".join(original) + "\n")
        head = self.commit("init")
        self.assertEqual(self.stamp(*PAGES), 0)
        lines = self.readme().splitlines()
        self.assertEqual(sum(l.startswith("checked_sources: ") for l in lines), 1, lines)
        lines = [l for l in lines if not l.startswith("checked_sources: ")]
        self.assertEqual(lines, original[:2] + [f"checked_commit: {head}", original[3],
                                                f"checked_date: {self.today}"] + original[5:])

    def test_stamps_only_named_pages(self):
        self.docs(stamp=None)
        head = self.commit("init")
        self.assertEqual(self.stamp("architecture.md", f"{DOCS}/structure.md"), 0)
        self.assertEqual(fm.read_stamp(self.root, f"{DOCS}/architecture.md"), (head, self.today))
        self.assertEqual(fm.read_stamp(self.root, f"{DOCS}/structure.md"), (head, self.today))
        self.assertEqual(fm.read_stamp(self.root, f"{DOCS}/README.md"), (None, None))

    def test_unknown_page_fails_and_writes_nothing(self):
        self.docs(stamp=None)
        self.commit("init")
        before = self.readme()
        self.assertEqual(self.stamp("README.md", "widgets.md"), 1)
        self.assertEqual(self.readme(), before)
        p = self.run_cli("stamp", "--root", str(self.root), "widgets.md")
        self.assertEqual(p.returncode, 1)
        self.assertIn("no such page", p.stderr)

    def test_refused_write_prints_the_stamp_to_add_and_keeps_the_page(self):
        # some sandboxes let a shell command read the repo but not write to it
        self.docs(stamp=None)
        head = self.commit("init")
        before = self.readme()
        real_write = Path.write_bytes

        def refuse_readme(path, *a, **k):
            if path.name == "README.md":
                raise PermissionError(13, "Operation not permitted")
            return real_write(path, *a, **k)

        out, err = io.StringIO(), io.StringIO()
        with mock.patch.object(Path, "write_bytes", refuse_readme), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = fm.stamp(self.root, DOCS, list(PAGES))
        self.assertEqual(code, 3)
        self.assertEqual(self.readme(), before)
        self.assertEqual(fm.read_stamp(self.root, f"{DOCS}/architecture.md"), (head, self.today))
        self.assertIn(f"{DOCS}/README.md", out.getvalue())
        self.assertIn(f"checked_commit: {head}\n", out.getvalue())
        self.assertIn(f"checked_date: {self.today}\n", out.getvalue())
        self.assertNotIn(f"{DOCS}/architecture.md", out.getvalue().split("could not write", 1)[-1])

    def test_outside_git_records_none(self):
        loose = self.tmp / "loose"
        self.page("README.md", "# Widgets\n", stamp=None, root=loose)
        self.assertEqual(self.stamp("README.md", root=loose), 0)
        self.assertEqual(fm.read_stamp(loose, f"{DOCS}/README.md"), ("none", self.today))

    def test_records_merge_base_with_origin_default_branch(self):
        self.docs(stamp=None)
        base = self.commit("init")
        bare = self.tmp / "origin.git"
        self.git("init", "-q", "--bare", str(bare), cwd=self.tmp)
        self.git("remote", "add", "origin", str(bare))
        self.git("push", "-q", "origin", "main")
        clone = self.tmp / "clone"
        self.git("clone", "-q", str(bare), str(clone), cwd=self.tmp)
        self.git("remote", "set-head", "origin", "main", cwd=clone)
        self.git("checkout", "-q", "-b", "feature", cwd=clone)
        self.write("src/importer.js", "export const importer = 1;\n", root=clone)
        branch = self.commit("feature work", cwd=clone)
        self.assertNotEqual(branch, base)
        self.assertEqual(self.stamp(*PAGES, root=clone), 0)
        self.assertEqual(fm.read_stamp(clone, f"{DOCS}/README.md"), (base, self.today))

    def test_without_origin_head_records_head_on_a_branch(self):
        self.docs(stamp=None)
        self.commit("init")
        self.git("checkout", "-q", "-b", "feature")
        self.write("src/importer.js", "export const importer = 1;\n")
        branch = self.commit("feature work")
        self.assertEqual(self.stamp(*PAGES), 0)
        self.assertEqual(fm.read_stamp(self.root, f"{DOCS}/README.md"), (branch, self.today))


# ---------- survey ----------

class SurveyTest(Base):
    def setUp(self):
        super().setUp()
        self.init_repo()

    def test_small_project_is_small(self):
        self.project()
        s = fm.survey(self.root)
        self.assertEqual(s["size_class"], "small")
        self.assertEqual(s["source_files"], 2)

    def test_env_names_listed_and_values_never_shown(self):
        self.project()
        example_value = "ex4mpleVal" + "ue12345"
        local_value = "l0calSecr" + "etValue987"
        self.write(".env.example", f"PARCEL_API_TOKEN={example_value}\nexport TRACKER_REGION=eu-west\n")
        self.write(".env", f"PARCEL_API_TOKEN={local_value}\n")
        s = fm.survey(self.root)
        self.assertEqual(s["env_names"], {".env.example": ["PARCEL_API_TOKEN", "TRACKER_REGION"]})
        for args in (("survey",), ("survey", "--json")):
            with self.subTest(args=args):
                p = self.run_cli(*args, "--root", str(self.root))
                self.assertEqual(p.returncode, 0, p.stderr)
                self.assertIn("PARCEL_API_TOKEN", p.stdout)
                for value in (example_value, local_value, "eu-west"):
                    self.assertNotIn(value, p.stdout)
                    self.assertNotIn(value, p.stderr)

    def test_package_json_notes_list_script_names(self):
        self.project()
        notes = {m["path"]: m["notes"] for m in fm.survey(self.root)["manifests"]}
        self.assertIn("scripts: dev, build, test", notes["package.json"])

    def test_areas_lose_no_file_and_split_a_dominant_folder(self):
        for sub in ("intake", "routing", "billing"):
            for i in range(6):
                self.write(f"src/{sub}/mod{i}.js", "export const x = 1;\n")
        self.write("tests/intake.test.js", "test();\n")
        self.write("tests/routing.test.js", "test();\n")
        self.write("main.py", "print('parcels')\n")
        s = fm.survey(self.root)
        areas = {a["path"]: a["files"] for a in s["areas"]}
        self.assertEqual(sum(areas.values()), s["source_files"])
        self.assertEqual(s["source_files"], 21)
        self.assertNotIn("src/", areas)
        for sub in ("intake", "routing", "billing"):
            self.assertEqual(areas.get(f"src/{sub}/"), 6, areas)

    def test_areas_lose_no_file_with_many_small_folders(self):
        source = [f"pkg{i}/mod{j}.js" for i in range(20) for j in range(i % 7 + 1)]
        source += [f"core/{s}/f{j}.js" for s in ("a", "b", "c", "d") for j in range(40)]
        source += ["top.js", "core/root.js"]
        areas = fm.suggest_areas(source)
        self.assertEqual(sum(a["files"] for a in areas), len(source))
        self.assertLessEqual(len(areas), 13)

    def test_existing_stamped_docs_folder_is_reported(self):
        self.project()
        self.write("handbook/README.md", front() + "# Parcel tracker docs\n")
        self.assertEqual(fm.survey(self.root)["fieldmanual_docs"], "handbook")

    def test_stamped_index_in_target_is_reported_and_target_not_taken(self):
        self.project()
        self.page("README.md", "# Parcel tracker docs\n")
        self.page("architecture.md", "# Architecture\n")
        s = fm.survey(self.root)
        self.assertEqual(s["fieldmanual_docs"], DOCS)
        self.assertEqual(s["target_taken"], [])

    def test_hand_written_docs_in_target_are_listed_as_taken(self):
        self.project()
        self.write(f"{DOCS}/README.md", "# Notes on the widgets\n")
        self.write(f"{DOCS}/setup.md", "---\ntitle: Setup\n---\n\n# Setup\n")
        s = fm.survey(self.root)
        self.assertIsNone(s["fieldmanual_docs"])
        self.assertEqual(s["target_taken"], [f"{DOCS}/README.md", f"{DOCS}/setup.md"])
        p = self.run_cli("survey", "--root", str(self.root))
        self.assertIn("already holds files this skill did not write", p.stdout)
        self.assertNotIn("fieldmanual docs already here", p.stdout)

    def test_hand_written_set_elsewhere_is_reported(self):
        self.project()
        self.write("docs/architecture.md", "# Architecture\n")
        self.write("docs/data-model.md", "# Data model\n")
        self.write("docs/changelog.md", "# Changes\n")
        s = fm.survey(self.root)
        self.assertEqual(s["existing_sets"], {"docs": ["docs/architecture.md", "docs/data-model.md"]})
        p = self.run_cli("survey", "--root", str(self.root))
        self.assertIn("already looks like a hand-written internal doc set", p.stdout)

    def test_hand_written_agent_file_is_reported_and_a_marked_one_is_not(self):
        self.project()
        self.write("AGENTS.md", "# House rules\n\n- Run the tests before pushing.\n")
        s = fm.survey(self.root)
        self.assertEqual(s["agent_files_unmarked"], ["AGENTS.md"])
        p = self.run_cli("survey", "--root", str(self.root))
        self.assertIn("AGENTS.md has no fieldmanual block", p.stdout)
        self.write("AGENTS.md", "# House rules\n\n" + fm.BLOCK_START + "\n## Internal docs\n"
                   + fm.BLOCK_END + "\n")
        self.write("CLAUDE.md", "# Notes\n")
        s = fm.survey(self.root)
        self.assertEqual(s["agent_files"], ["AGENTS.md", "CLAUDE.md"])
        self.assertEqual(s["agent_files_unmarked"], ["CLAUDE.md"])

    def test_one_architecture_file_or_a_fieldmanual_set_is_not_a_second_set(self):
        self.project()
        self.write("ARCHITECTURE.md", "# Architecture\n")
        self.assertEqual(fm.survey(self.root)["existing_sets"], {})
        self.docs()
        self.write(f"{DOCS}/data-model.md", front() + "# Data model\n")
        self.assertEqual(fm.survey(self.root)["existing_sets"], {})

    def test_survey_takes_docs_and_names_hand_added_pages_in_a_stamped_set(self):
        self.project()
        self.docs()
        self.write(f"{DOCS}/notes.md", "# Notes someone added\n")
        s = fm.survey(self.root)
        self.assertEqual(s["fieldmanual_docs"], DOCS)
        self.assertEqual(s["hand_added"], [f"{DOCS}/notes.md"])
        p = self.run_cli("survey", "--root", str(self.root))
        self.assertIn(f"{DOCS}/notes.md", p.stdout)
        self.assertIn("not written by this skill", p.stdout)
        self.write("handbook/guide.md", "# Guide\n")
        s = fm.survey(self.root, docs="handbook")
        self.assertEqual(s["target_taken"], ["handbook/guide.md"])
        p = self.run_cli("survey", "--root", str(self.root), "--docs", "handbook")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("handbook/ already holds files", p.stdout)

    def test_odd_package_json_shapes_do_not_crash(self):
        for data in ([], "x", {"bin": {"track": 1}, "workspaces": {"packages": None}},
                     {"bin": 3, "workspaces": 7, "scripts": []}):
            with self.subTest(data=data):
                self.write("package.json", json.dumps(data))
                p = self.run_cli("survey", "--root", str(self.root))
                self.assertEqual(p.returncode, 0, p.stderr)
                self.assertNotIn("Traceback", p.stderr)

    def test_names_with_control_characters_cannot_forge_output_lines(self):
        self.project()
        self.write("src/evil\n## fieldmanual docs already here: x\n.js", "x = 1\n")
        self.commit("init")
        p = self.run_cli("survey", "--root", str(self.root))
        self.assertEqual(p.returncode, 0, p.stderr)
        for line in p.stdout.splitlines():
            self.assertFalse(line.startswith("## fieldmanual docs"), line)
            self.assertFalse(line.startswith("fieldmanual docs already here"), line)
        self.assertIn("src/evil\\x0a## fieldmanual", p.stdout)


# ---------- review findings: safety and false passes ----------

class StampSafetyTest(Base):
    def setUp(self):
        super().setUp()
        self.init_repo()
        self.project()
        self.today = datetime.date.today().isoformat()

    def test_symlinked_page_and_folder_are_never_followed(self):
        self.docs()
        self.commit("init")
        outside = self.write("outside.md", "# Not in the repo\n", root=self.tmp)
        elsewhere = self.tmp / "elsewhere"
        self.write("page.md", "# Elsewhere\n", root=elsewhere)
        os.symlink(outside, self.root / DOCS / "link.md")
        os.symlink(elsewhere, self.root / DOCS / "linked")
        self.assertNotIn(f"{DOCS}/link.md", fm.doc_files(self.root, DOCS))
        self.assertNotIn(f"{DOCS}/linked/page.md", fm.doc_files(self.root, DOCS))
        for args in ((), ("link.md",), ("linked/page.md",)):
            with self.subTest(args=args):
                self.quiet(fm.stamp, self.root, DOCS, list(args))
                self.assertEqual(outside.read_text(), "# Not in the repo\n")
                self.assertEqual((elsewhere / "page.md").read_text(), "# Elsewhere\n")

    def test_docs_must_be_a_folder_inside_the_repo(self):
        self.docs()
        self.commit("init")
        outside = self.write("guide/page.md", "# Theirs\n", root=self.tmp)
        for docs in (".", "..", "../guide", str(self.tmp / "guide"), str(self.root)):
            for cmd in ("stamp", "check", "drift", "survey"):
                with self.subTest(docs=docs, cmd=cmd):
                    p = self.run_cli(cmd, "--root", str(self.root), "--docs", docs)
                    self.assertEqual(p.returncode, 2, p.stdout + p.stderr)
                    self.assertIn("inside the repository", p.stderr)
                    self.assertNotIn("Traceback", p.stderr)
        self.assertEqual(outside.read_text(), "# Theirs\n")
        p = self.run_cli("check", "--root", str(self.root), "--docs", str(self.root / DOCS))
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)

    def test_plain_stamp_restamps_only_its_own_pages(self):
        self.docs()
        self.write(f"{DOCS}/notes.md", "# Notes someone added\n")
        head = self.commit("init")
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(fm.stamp(self.root, DOCS, []), 0)
        self.assertEqual((self.root / DOCS / "notes.md").read_text(), "# Notes someone added\n")
        self.assertIn(f"not ours, skipped: {DOCS}/notes.md", out.getvalue())
        self.assertEqual(fm.read_stamp(self.root, f"{DOCS}/README.md"), (head, self.today))
        self.assertEqual(self.quiet(fm.stamp, self.root, DOCS, ["notes.md"]), 0)
        self.assertEqual(fm.read_stamp(self.root, f"{DOCS}/notes.md"), (head, self.today))

    def test_bad_pages_stop_stamp_before_it_writes_anything(self):
        self.docs(stamp=None)
        (self.root / DOCS / "latin.md").write_bytes(b"# Caf\xe9\n")
        (self.root / DOCS / "folder.md").mkdir()
        self.commit("init")
        before = (self.root / DOCS / "README.md").read_text()
        p = self.run_cli("stamp", "--root", str(self.root), *PAGES, "latin.md")
        self.assertEqual(p.returncode, 2, p.stdout + p.stderr)
        self.assertIn("latin.md", p.stderr)
        self.assertNotIn("Traceback", p.stderr)
        self.assertEqual((self.root / DOCS / "README.md").read_text(), before)
        p = self.run_cli("stamp", "--root", str(self.root), *PAGES)
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)

    def test_git_runs_without_the_repos_own_command_hooks(self):
        ran = {k: self.tmp / f"ran-{k}" for k in ("monitor", "filter", "index-hook", "verify")}

        def program(name, body):
            p = self.write(name, f"#!/bin/sh\n{body}\n", root=self.tmp)
            p.chmod(0o755)
            return p

        monitor = program("monitor.sh", f"touch '{ran['monitor']}'\nexit 1")
        clean = program("clean.sh", f"touch '{ran['filter']}'\ncat")
        self.docs()
        self.write(".gitattributes", "*.js filter=spy\n")
        self.commit("init")
        self.git("config", "core.fsmonitor", str(monitor))
        self.git("config", "filter.spy.clean", str(clean))
        hook = self.root / ".git" / "hooks" / "post-index-change"
        hook.parent.mkdir(exist_ok=True)
        hook.write_text(f"#!/bin/sh\ntouch '{ran['index-hook']}'\n")
        hook.chmod(0o755)
        # a signed commit, and settings that would verify it whenever log shows it
        verify = program("verify.sh", f"touch '{ran['verify']}'\nexit 1")
        tree = self.git("rev-parse", "HEAD^{tree}")
        parent = self.git("rev-parse", "HEAD")
        who = f"test <test@example.invalid> {int(datetime.datetime.now().timestamp())} +0000"
        raw = (f"tree {tree}\nparent {parent}\nauthor {who}\ncommitter {who}\n"
               "gpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n -----END PGP SIGNATURE-----\n\nsigned\n")
        obj = subprocess.run(GIT + ["hash-object", "-t", "commit", "-w", "--stdin"], cwd=self.root, input=raw,
                             capture_output=True, text=True, env=self.env).stdout.strip()
        self.git("update-ref", "HEAD", obj)
        self.git("config", "log.showSignature", "true")
        self.git("config", "gpg.program", str(verify))
        self.write("src/app.js", APP_JS + "// changed\n")
        os.utime(self.root / "src/app.js", (1, 1))  # stat-dirty, so a refresh would read it
        self.quiet(fm.survey, self.root)
        self.quiet(fm.check, self.root, DOCS, 0)
        self.quiet(fm.drift, self.root, DOCS)
        self.quiet(fm.stamp, self.root, DOCS, [])
        for name, marker in ran.items():
            self.assertFalse(marker.exists(), name)


class CheckPointerTest(Base):
    def setUp(self):
        super().setUp()
        self.project()
        self.write("src/shapes.py", "class Parcel:\n    def weigh(self):\n        return 1\n\n"
                   "# legacyRate was removed\nROUTES = ['GET /parcels/:id']\n")

    def errors_for(self, body):
        self.docs(arch="# Architecture\n\n" + body + "\n")
        return [m for _, _, m in self.check()["errors"]]

    def test_bare_dotted_names_issue_refs_imports_and_hash_routes_are_not_paths(self):
        self.assertEqual(self.errors_for("`Node.js`, `Next.js`, `request.json`, `res.json`, "
                                         "`vercel/next.js#4567`, `../services/fees.js`, `/#/settings`"), [])

    def test_symbols_by_file_type(self):
        self.write("scripts/migrate.sh", "# deploy helper\necho \"$DEPLOY_ENV\"\n")
        self.write("src/User.php", "<?php\n$config = load();\n")
        self.write("web/app.css", "/* nav */\n#main-nav { color: red; }\n")
        self.write("src/model.rs", "#[derive(Serialize)]\npub struct Loan;\nimpl Loan {\n    pub fn close(&self) {}\n}\n")
        self.write("docs/guide.md", "# Guide\n\n## Getting started\n\nHello.\n")
        self.assertEqual(self.errors_for(
            "`scripts/migrate.sh#DEPLOY_ENV`, `src/User.php#config`, `web/app.css#main-nav`, "
            "`src/model.rs#Serialize`, `src/model.rs#Loan::close`, `docs/guide.md#getting-started`, "
            "`docs/guide.md#Getting started`"), [])
        self.assertEqual(len(self.errors_for("`src/model.rs#Loan::open`")), 1)
        self.assertEqual(len(self.errors_for("`docs/guide.md#Installing`")), 1)

    def test_path_with_a_space_is_cannot_check_never_dropped(self):
        self.docs(arch="# Architecture\n\n`src/my parcels.js#track`.\n")
        r = self.check()
        self.assertEqual(len(r["cannot_check"]), 1, r)

    def test_symlinked_docs_folder_is_an_error(self):
        real = self.root / "handbook"
        real.mkdir()
        self.page("README.md", "# Docs\n", root=self.tmp / "elsewhere")
        (self.root / "docs").mkdir()
        os.symlink(self.tmp / "elsewhere" / DOCS, self.root / DOCS)
        r = self.check()
        self.assertTrue(any("symlink" in m for _, _, m in r["errors"]), r["errors"])

    def test_missing_root_level_file_is_an_error(self):
        for span, missing in (("`gone.py#handler`", "gone.py"), ("`Makefile`", "Makefile"),
                              ("`package.json#nothere`", None)):
            with self.subTest(span=span):
                errs = self.errors_for("See " + span + ".")
                self.assertEqual(len(errs), 1, errs)
                if missing:
                    self.assertIn(missing, errs[0])

    def test_call_parens_class_method_and_routes_are_checked(self):
        self.assertEqual(self.errors_for("`src/app.js#track()` and `src/shapes.py#Parcel.weigh` and "
                                         "`src/shapes.py#GET /parcels/:id`"), [])
        for span in ("`src/app.js#vanish()`", "`src/shapes.py#Parcel.fly`", "`src/shapes.py#POST /parcels`"):
            with self.subTest(span=span):
                self.assertEqual(len(self.errors_for(span)), 1)

    def test_symbol_only_in_a_comment_is_missing(self):
        self.assertEqual(len(self.errors_for("`src/shapes.py#legacyRate`")), 1)

    def test_pointers_it_cannot_check_are_reported_and_fail_under_strict(self):
        big = self.write("src/huge.js", "// filler\n" * 220_000 + "export const deep = 1;\n")
        self.assertGreater(big.stat().st_size, 2_000_000)
        self.docs(arch="# Architecture\n\n`src/huge.js#deep` and `src/#track`.\n")
        r = self.check()
        self.assertEqual(r["errors"], [])
        self.assertEqual(len(r["cannot_check"]), 2, r["cannot_check"])
        self.assertEqual(len(fm.check(self.root, DOCS, strict=True)["errors"]), 2)
        p = self.run_cli("check", "--strict")
        self.assertEqual(p.returncode, 1, p.stdout)
        self.assertIn("cannot check", p.stdout)

    def test_pointers_and_links_outside_the_repo_are_errors(self):
        self.write("secret.txt", "outside\n", root=self.tmp)
        errs = self.errors_for("`src/../../secret.txt` and [up](../../../secret.txt) and "
                               "`src/../../secret.txt#outside`")
        self.assertEqual(len(errs), 3, errs)
        for e in errs:
            self.assertIn("outside the repository", e)


class LineEndingTest(Base):
    def test_crlf_page_keeps_one_frontmatter_and_its_line_endings(self):
        self.init_repo()
        self.project()
        self.docs()
        crlf = "---\r\ntitle: Docs\r\nchecked_commit: none\r\nchecked_date: 2020-01-01\r\n---\r\n\r\n# Docs\r\n"
        (self.root / DOCS / "README.md").write_bytes(crlf.encode())
        head = self.commit("init")
        self.assertEqual(self.quiet(fm.stamp, self.root, DOCS, ["README.md"]), 0)
        data = (self.root / DOCS / "README.md").read_bytes()
        self.assertEqual(data.count(b"---"), 2, data)
        self.assertEqual(data.count(b"\n"), data.count(b"\r\n"), data)
        self.assertEqual(fm.read_stamp(self.root, f"{DOCS}/README.md")[0], head)


class UncommittedTest(Base):
    def setUp(self):
        super().setUp()
        self.init_repo()
        self.project()
        self.docs(arch="# Architecture\n\nEntry is `src/app.js`; tracking is in `src/parcels/`.\n", stamp=None)
        self.commit("init")
        self.assertEqual(self.quiet(fm.stamp, self.root, DOCS, list(PAGES)), 0)
        self.commit("stamp")

    def test_uncommitted_edit_to_a_named_file_or_folder_is_not_current(self):
        for rel, text in (("src/app.js", APP_JS + "// not committed\n"),
                          ("src/parcels/track.js", "export const track = () => 2;\n")):
            with self.subTest(rel=rel):
                self.git("checkout", "-q", "--", ".")
                self.write(rel, text)
                d = fm.drift(self.root, DOCS)
                arch = next((p for p in d["pages"] if p["page"].endswith("architecture.md")), None)
                self.assertIsNotNone(arch, d)
                self.assertTrue(arch["uncommitted"], arch)
                p = self.run_cli("drift", "--root", str(self.root))
                self.assertIn("uncommitted changes", p.stdout)
                self.assertNotIn("no page names code that changed", p.stdout)
                errs = [m for d_, _, m in fm.check(self.root, DOCS, max_behind=0)["errors"]
                        if d_.endswith("architecture.md")]
                self.assertTrue(any("uncommitted" in m for m in errs), errs)

    def test_clean_tree_right_after_stamping_is_current(self):
        self.assertEqual(fm.drift(self.root, DOCS)["pages"], [])
        self.assertEqual(fm.check(self.root, DOCS, max_behind=0)["errors"], [])


class MaxBehindTest(Base):
    def test_stamp_from_before_the_first_commit_fails_once_there_are_commits(self):
        self.init_repo()
        self.project()
        self.docs(stamp=("none", "2026-01-01"))
        self.commit("init")
        r = fm.check(self.root, DOCS, max_behind=5)
        self.assertEqual(len(r["errors"]), len(PAGES), r["errors"])
        self.assertEqual(fm.check(self.root, DOCS)["errors"], [])

    def squash_setup(self):
        self.init_repo()
        self.project()
        self.docs(stamp=None)
        self.commit("init")
        bare = self.tmp / "origin.git"
        self.git("init", "-q", "--bare", str(bare), cwd=self.tmp)
        self.git("remote", "add", "origin", str(bare))
        self.git("push", "-q", "origin", "main")
        self.git("fetch", "-q", "origin")
        self.git("remote", "set-head", "origin", "main")
        self.git("checkout", "-q", "-b", "feature")
        self.write("src/app.js", APP_JS + "// feature work\n")
        self.commit("feature work")
        self.assertEqual(self.quiet(fm.stamp, self.root, DOCS, list(PAGES)), 0)
        self.commit("stamp")

    def test_drift_right_after_stamping_on_a_branch_lists_nothing(self):
        self.squash_setup()
        d = fm.drift(self.root, DOCS)
        self.assertEqual(d["pages"], [], d)

    def test_after_a_squash_merge_an_unchanged_page_is_current(self):
        self.squash_setup()
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--squash", "feature")
        self.commit("feature (squashed)")
        self.git("branch", "-q", "-D", "feature")
        self.assertEqual(fm.check(self.root, DOCS, max_behind=0)["errors"], [])
        self.assertEqual(fm.drift(self.root, DOCS)["pages"], [])
        self.write("src/app.js", APP_JS + "// after the merge\n")
        self.commit("later")
        late = sorted(d for d, _, m in fm.check(self.root, DOCS, max_behind=0)["errors"])
        self.assertIn(f"{DOCS}/architecture.md", late)

    def test_unknown_count_fails_under_max_behind(self):
        self.init_repo()
        self.project()
        self.docs()
        head = self.commit("init")
        self.docs(stamp=(head, "2026-01-01"))
        self.commit("stamp")
        real = fm.run_git

        def no_count(root, *args):
            return None if args[:1] == ("rev-list",) else real(root, *args)

        with mock.patch.object(fm, "run_git", no_count):
            r = fm.check(self.root, DOCS, max_behind=5)
        self.assertTrue(any("cannot tell" in m for _, _, m in r["errors"]), r["errors"])

    def test_fresh_stamp_on_a_feature_branch_passes_max_behind_zero(self):
        self.init_repo()
        self.project()
        self.docs(stamp=None)
        self.commit("init")
        bare = self.tmp / "origin.git"
        self.git("init", "-q", "--bare", str(bare), cwd=self.tmp)
        self.git("remote", "add", "origin", str(bare))
        self.git("push", "-q", "origin", "main")
        self.git("fetch", "-q", "origin")
        self.git("remote", "set-head", "origin", "main")
        self.git("checkout", "-q", "-b", "feature")
        self.write("src/app.js", APP_JS + "// feature work\n")
        self.commit("feature work")
        self.assertEqual(self.quiet(fm.stamp, self.root, DOCS, list(PAGES)), 0)
        self.commit("stamp")
        self.assertEqual(fm.check(self.root, DOCS, max_behind=0)["errors"], [])
        self.write("src/app.js", APP_JS + "// later\n")
        self.commit("later")
        late = sorted(d for d, _, m in fm.check(self.root, DOCS, max_behind=0)["errors"])
        self.assertEqual(late, [f"{DOCS}/architecture.md", f"{DOCS}/structure.md"])  # `src/app.js`, `src/`


class DriftNamesTest(Base):
    def test_non_ascii_file_name_is_seen(self):
        self.init_repo()
        self.write("src/café.js", "export const cafe = 1;\n")
        self.docs(arch="# Architecture\n\nThe café is `src/café.js`.\n", stamp=None)
        self.commit("init")
        self.assertEqual(self.quiet(fm.stamp, self.root, DOCS, list(PAGES)), 0)
        self.commit("stamp")
        self.write("src/café.js", "export const cafe = 2;\n")
        self.commit("change")
        d = fm.drift(self.root, DOCS)
        arch = next((p for p in d["pages"] if p["page"].endswith("architecture.md")), None)
        self.assertIsNotNone(arch, d)
        self.assertEqual([r["path"] for r in arch["changed"]], ["src/café.js"])


if __name__ == "__main__":
    unittest.main()
