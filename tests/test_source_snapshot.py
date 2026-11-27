"""Source snapshot tests use local Git only; no commits, model calls or network."""

import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest import mock


MODULE_PATH = Path(__file__).resolve().parents[1] / "assets/design-flow/source_snapshot.py"
spec = importlib.util.spec_from_file_location("design_flow_source_snapshot", MODULE_PATH)
snapshot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snapshot)


class SourceSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(self.temp.cleanup)
        self.project = Path(self.temp.name).resolve() / "project"
        self.project.mkdir()
        self.git("init", "--quiet")
        self.destination = self.project / ".design-flow/iterations/test/source"

    def git(self, *args):
        return subprocess.run(["git", "-C", str(self.project), *args], check=True,
                              capture_output=True, timeout=10).stdout

    def write(self, relative, text):
        path = self.project / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def read_manifest(self):
        return json.loads((self.destination / "manifest.json").read_text(encoding="utf-8"))

    def test_tracks_modified_untracked_deleted_and_excludes_ignored_credentials(self):
        source = self.write("src/main.js", "staged content\n")
        deleted = self.write("src/deleted.js", "to delete\n")
        self.git("add", "src/main.js", "src/deleted.js")
        source.write_text("user edits preserved\n", encoding="utf-8")
        deleted.unlink()
        self.write("src/new component.js", "new code\n")
        self.write(".gitignore", "ignored.txt\n")
        self.write("ignored.txt", "ignored fixture\n")
        self.write(".env.local", "fixture secret\n")
        self.write("private.pem", "fixture key\n")
        self.write(".codex/auth.json", "fixture auth\n")
        self.write("dist/output.js", "generated fixture\n")
        before_index = self.git("ls-files", "--stage")
        result = snapshot.snapshot_project(self.project, self.destination)
        manifest = self.read_manifest()
        entries = {entry["path"]: entry for entry in manifest["entries"]}
        self.assertEqual((self.destination / "files/src/main.js").read_text(), "user edits preserved\n")
        self.assertEqual(source.read_text(), "user edits preserved\n")
        self.assertEqual(entries["src/deleted.js"]["kind"], "missing")
        self.assertIn("src/new component.js", entries)
        self.assertNotIn("ignored.txt", entries)
        self.assertNotIn(".env.local", entries)
        self.assertNotIn(".codex/auth.json", entries)
        self.assertEqual(manifest["excluded"]["by_reason"]["credential_or_private_key_filename"], 3)
        self.assertEqual(manifest["excluded"]["by_reason"]["generated_or_cache"], 1)
        self.assertEqual(result["files"], 3)
        self.assertEqual(self.git("ls-files", "--stage"), before_index)
        self.assertEqual(result["manifest"], ".design-flow/iterations/test/source/manifest.json")
        self.assertEqual(len(entries["src/main.js"]["sha256"]), 64)

    def test_external_symlink_only_records_target(self):
        outside = Path(self.temp.name) / "outside.txt"
        outside.write_text("never copy this fixture\n", encoding="utf-8")
        link = self.project / "external-link"
        link.symlink_to(outside)
        snapshot.snapshot_project(self.project, self.destination)
        entry = self.read_manifest()["entries"][0]
        self.assertEqual(entry["kind"], "symlink")
        self.assertEqual(entry["target"], str(outside))
        self.assertFalse((self.destination / "files/external-link").exists())
        self.assertEqual(self.read_manifest()["total_bytes"], 0)

    def test_workflow_output_is_excluded_and_existing_snapshot_is_preserved(self):
        self.write("src/index.js", "fixture source\n")
        self.write(".design-flow/iterations/old/large.log", "fixture old log\n")
        self.write(".design-flow/runs/old/evidence.png", "fixture evidence\n")
        self.write(".design-flow/run.lock", "fixture active lock\n")
        snapshot.snapshot_project(self.project, self.destination)
        manifest = self.read_manifest()
        self.assertEqual(manifest["excluded"]["by_reason"]["workflow_run_output"], 3)
        previous = (self.destination / "manifest.json").read_bytes()
        with self.assertRaises(snapshot.SnapshotError):
            snapshot.snapshot_project(self.project, self.destination)
        self.assertEqual((self.destination / "manifest.json").read_bytes(), previous)

    def test_rejects_outside_or_nonempty_destination(self):
        self.write("src/a.js", "fixture\n")
        with self.assertRaises(snapshot.SnapshotError):
            snapshot.snapshot_project(self.project, Path(self.temp.name) / "outside")
        self.destination.mkdir(parents=True)
        existing = self.destination / "files/user.txt"
        existing.parent.mkdir()
        existing.write_text("preserve\n")
        with self.assertRaises(snapshot.SnapshotError):
            snapshot.snapshot_project(self.project, self.destination)
        self.assertEqual(existing.read_text(), "preserve\n")

    def test_size_limit_does_not_publish_a_partial_manifest(self):
        self.write("src/a.js", "longer than the test cap\n")
        with mock.patch.object(snapshot, "MAX_FILE_BYTES", 4), self.assertRaises(snapshot.SnapshotError):
            snapshot.snapshot_project(self.project, self.destination)
        self.assertFalse((self.destination / "manifest.json").exists())
        self.assertFalse((self.destination / ".snapshot-in-progress").exists())


if __name__ == "__main__":
    unittest.main()
