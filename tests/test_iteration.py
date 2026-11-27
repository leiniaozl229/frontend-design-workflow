"""Offline controller tests. No agent account or model is contacted."""

from contextlib import redirect_stderr, redirect_stdout
import base64
import importlib.util
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock


MODULE_PATH = Path(__file__).resolve().parents[1] / "assets/design-flow/iterate.py"
spec = importlib.util.spec_from_file_location("iteration_test_module", MODULE_PATH)
iteration = importlib.util.module_from_spec(spec)
spec.loader.exec_module(iteration)
REAL_CODEX_CHECK = iteration.legacy.check_codex_agents

# A tiny valid image fixture, never represented as a real browser screenshot.
PNG_FIXTURE = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jV5kAAAAASUVORK5CYII=")


class IterationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(self.temp.cleanup)
        self.project = Path(self.temp.name).resolve()
        self.flow = self.project / ".design-flow"
        self.flow.mkdir()
        (self.flow / "brief.md").write_text("Frozen requirement\n", encoding="utf-8")
        (self.flow / "orchestrator.md").write_text("{{BRIEF_PATH}} {{RUN_DIR}} {{RUN_ID}}", encoding="utf-8")
        (self.flow / "result.schema.json").write_text('{"type":"object"}', encoding="utf-8")
        (self.flow / "iteration.md").write_text(
            "\n".join(key + " {{" + key + "}}" for key in sorted(iteration.PLACEHOLDERS)), encoding="utf-8")
        (self.flow / "iteration.schema.json").write_text('{"type":"object"}', encoding="utf-8")
        agents = self.project / ".codex/agents"
        agents.mkdir(parents=True)
        (agents.parent / "config.toml").write_text("[agents]\nenabled = true\n", encoding="utf-8")
        for role in iteration.ROLES:
            (agents / (role + ".toml")).write_text(
                f'name="{role}"\ndescription="fixture"\ndeveloper_instructions="fixture"\n', encoding="utf-8")
        self.image = self.project / "reference.png"
        self.image.write_bytes(PNG_FIXTURE)
        self.ref = {"id": "ref-1", "kind": "image", "source": "reference.png", "mode": "reproduce",
                    "target": "main", "focus": ["layout"], "notes": "fixture"}
        self.references = self.flow / "references.json"
        self.references.write_text(json.dumps({"references": [self.ref]}), encoding="utf-8")
        self.calls = []
        if iteration.legacy.tomllib is None:
            # The Codex CLI role check needs Python 3.11+; controller behaviour is tested regardless.
            patcher = mock.patch.object(iteration.legacy, "check_codex_agents")
            patcher.start()
            self.addCleanup(patcher.stop)

    def fake_snapshot(self, project, destination):
        destination.mkdir(parents=True)
        manifest = destination / "manifest.json"
        manifest.write_text('{"fixture":true}\n', encoding="utf-8")
        return {"manifest": manifest.relative_to(project).as_posix(), "files": 0, "total_bytes": 0,
                "entries": [], "excluded": []}

    def payload(self, round_dir, failed=(), status="reviewed", *, output_root=None):
        output_root = output_root or self.project
        series = round_dir.parent.parent
        number = int(round_dir.name)
        for name in iteration.BASELINE_FILES:
            path = series / name
            if not path.exists():
                path.write_text(name + " fixed fixture baseline\n", encoding="utf-8")
        proof = round_dir / "evidence.txt"
        proof.write_text("simulated reviewer evidence\n", encoding="utf-8")
        evidence = [proof.relative_to(output_root).as_posix()]
        screenshot = round_dir / "evidence/visual/fixture.png"
        screenshot.parent.mkdir(parents=True, exist_ok=True)
        screenshot.write_bytes(PNG_FIXTURE)
        screenshot_evidence = evidence + [screenshot.relative_to(output_root).as_posix()]
        categories = sorted(iteration.CHECKS)
        return {
            "run_id": series.name, "round": number, "status": status, "summary": "fixture review",
            "artifacts": [(series / name).relative_to(output_root).as_posix() for name in iteration.BASELINE_FILES],
            "checks": [{"name": name, "status": "failed" if name in failed else "passed",
                        "evidence": screenshot_evidence if name in {"visual", "responsive"} else evidence,
                        "detail": "fixture"} for name in categories],
            "agents": [{"name": name, "thread_id": f"fixture-{number}-{name}", "result": "fixture"}
                       for name in sorted(iteration.ROLES if number == 1 else iteration.ROLES - {"design_architect"})],
            "criteria": [{"id": name.upper(), "description": "Fixed criterion " + name, "category": name,
                          "priority": "major", "status": "failed" if name in failed else "passed",
                          "evidence": evidence, "detail": "fixture"} for name in categories],
            "issues": [{"id": "ISSUE-" + name.upper(), "criterion_id": name.upper(), "description": "A gap",
                        "suggestion": "Correct the gap", "evidence": evidence} for name in sorted(failed)],
            "references": [{"id": "ref-1", "status": "examined", "evidence": evidence, "detail": "fixture reference"}],
            "unresolved": ["Remaining " + name for name in sorted(failed)],
        }

    def run_with(self, outcomes, extra=(), hook=None):
        def execute(command, prompt, project, round_dir, timeout):
            self.calls.append((command, prompt, round_dir, timeout))
            index = int(round_dir.name) - 1
            result = self.payload(round_dir, outcomes[min(index, len(outcomes) - 1)])
            if hook:
                hook(result, command, prompt, round_dir)
            (round_dir / "result.json").write_text(json.dumps(result), encoding="utf-8")
            (round_dir / "events.jsonl").write_text('{"fixture":true}\n', encoding="utf-8")
        with mock.patch.object(iteration.legacy, "preflight", return_value="codex"), \
             mock.patch.object(iteration, "snapshot_project", side_effect=self.fake_snapshot), \
             mock.patch.object(iteration, "execute_round", side_effect=execute), \
             redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            code = iteration.main(["--project", str(self.project), "--executor", "cli", *extra])
        state_path = next((self.flow / "iterations").glob("*/loop.json"))
        return code, json.loads(state_path.read_text()), state_path.parent

    def test_initial_failure_is_followed_by_success_and_attaches_frozen_image(self):
        original = self.image.read_bytes()
        def hook(result, command, prompt, round_dir):
            if result["round"] == 1:
                self.image.write_bytes(b"changed original")
                (self.flow / "brief.md").write_text("changed original brief", encoding="utf-8")
        code, state, series = self.run_with([{"visual"}, set()], hook=hook)
        self.assertEqual(code, 0)
        self.assertEqual(state["status"], "completed")
        self.assertEqual(state["current_round"], 2)
        self.assertEqual(state["best_round"], 2)
        self.assertEqual(state["budget"]["max_seconds"], 10800)
        self.assertEqual(state["budget"]["round_seconds"], 3600)
        self.assertEqual((series / "inputs/brief.md").read_text(), "Frozen requirement\n")
        for command, prompt, _, timeout in self.calls:
            attached = [Path(item.removeprefix("--image=")) for item in command if item.startswith("--image=")]
            self.assertEqual(len(attached), 1)
            self.assertEqual(attached[0].read_bytes(), original)
            self.assertTrue(attached[0].is_relative_to(series / "inputs"))
            self.assertLessEqual(timeout, state["budget"]["round_seconds"])
        self.assertIn('"PREVIOUS_RESULT"', json.dumps(iteration.PLACEHOLDERS, default=list))
        self.assertIn("rounds/001/result.json", self.calls[1][1])
        self.assertFalse((self.flow / "run.lock").exists())

    def test_round_budget_and_stagnation_stop_without_extra_launch(self):
        code, state, _ = self.run_with([{"visual"}], ["--max-rounds", "2", "--patience", "10"])
        self.assertEqual((code, state["status"], len(self.calls)), (2, "budget_exhausted", 2))
        self.calls.clear()
        with mock.patch.object(iteration.uuid, "uuid4") as new_id:
            new_id.return_value.hex = "abcdef1234567890"
            code, state, _ = self.run_with([{"visual"}], ["--max-rounds", "6", "--patience", "2"])
        # Read the second run explicitly; fixture run_with's glob ordering is unspecified.
        states = [json.loads(path.read_text()) for path in (self.flow / "iterations").glob("*/loop.json")]
        stalled = next(item for item in states if item["status"] == "stalled")
        self.assertEqual((code, stalled["current_round"], len(self.calls)), (2, 3, 3))

    def test_frozen_input_tampering_stops_after_one_round(self):
        def hook(result, command, prompt, round_dir):
            (round_dir.parent.parent / "inputs/brief.md").write_text("tampered", encoding="utf-8")
        code, state, _ = self.run_with([{"visual"}], hook=hook)
        self.assertEqual((code, state["status"], len(self.calls)), (3, "invalid_result", 1))
        self.assertIn("冻结输入", state["reason"])

    def test_frozen_criteria_and_documents_cannot_be_redefined(self):
        def hook(result, command, prompt, round_dir):
            if result["round"] == 2:
                result["criteria"][0]["description"] = "Easier criterion"
        code, state, _ = self.run_with([{"visual"}], hook=hook)
        self.assertEqual((code, state["status"], len(self.calls)), (3, "invalid_result", 2))
        self.assertIn("验收条目", state["reason"])
        self.calls.clear()
        def document_hook(result, command, prompt, round_dir):
            if result["round"] == 2:
                (round_dir.parent.parent / "acceptance.md").write_text("weaker acceptance", encoding="utf-8")
        with mock.patch.object(iteration.uuid, "uuid4") as new_id:
            new_id.return_value.hex = "fedcba9876543210"
            code, _, _ = self.run_with([{"visual"}], hook=document_hook)
        newest = next(path for path in (self.flow / "iterations").glob("*fedcba98/loop.json"))
        self.assertEqual(code, 3)
        self.assertIn("基准文档", json.loads(newest.read_text())["reason"])

    def test_bad_evidence_or_failed_criteria_cannot_claim_completion(self):
        directory = self.flow / "iterations/fixture/rounds/001"
        directory.mkdir(parents=True)
        for mutation in (
            lambda data: data["checks"][0].update(evidence=[]),
            lambda data: data["criteria"][0].update(evidence=["../escape.txt"]),
            lambda data: data["criteria"][0].update(status="failed"),
            lambda data: data["criteria"][0].update(priority="whatever"),
            lambda data: data.update(round=True),
            lambda data: data.update(extra="unexpected"),
            lambda data: data["references"].clear(),
        ):
            data = self.payload(directory)
            mutation(data)
            with self.subTest(data=data), self.assertRaises(iteration.WorkflowError):
                iteration.validate_round(data, self.project, directory.parent.parent, 1, {"ref-1"})

    def test_reference_validation_rejects_escape_bad_image_credentials_and_duplicates(self):
        mutations = (
            lambda ref: ref.update(source="../outside.png"),
            lambda ref: ref.update(source=".design-flow/brief.md"),
            lambda ref: ref.update(kind="url", source="https://user:pass@example.test/page"),
            lambda ref: ref.update(kind="url", source="file:///tmp/image.png"),
            lambda ref: ref.update(focus=[]),
            lambda ref: ref.update(id="../unsafe"),
        )
        for mutate in mutations:
            ref = dict(self.ref)
            mutate(ref)
            self.references.write_text(json.dumps({"references": [ref]}), encoding="utf-8")
            with self.subTest(ref=ref), self.assertRaises(iteration.WorkflowError):
                iteration.load_references(self.project, self.references)
        self.references.write_text(json.dumps({"references": [self.ref, self.ref]}), encoding="utf-8")
        with self.assertRaises(iteration.WorkflowError):
            iteration.load_references(self.project, self.references)

    def test_baseline_reference_is_frozen_and_requires_an_image(self):
        baseline = dict(self.ref, mode="baseline")
        self.references.write_text(json.dumps({"references": [baseline]}), encoding="utf-8")

        code, state, series = self.run_with([set()])

        self.assertEqual((code, state["status"]), (0, "completed"))
        frozen = json.loads((series / "inputs/references.json").read_text())["references"][0]
        self.assertEqual(frozen["mode"], "baseline")
        image = self.project / frozen["source"]
        self.assertTrue(image.is_relative_to(series / "inputs"))
        self.assertEqual(image.read_bytes(), PNG_FIXTURE)

        url_baseline = dict(baseline, kind="url", source="https://example.test/page")
        self.references.write_text(json.dumps({"references": [url_baseline]}), encoding="utf-8")
        with self.assertRaisesRegex(iteration.WorkflowError, "基线参考必须是页面截图文件"):
            iteration.load_references(self.project, self.references)

    def test_visual_pass_requires_current_round_image_not_report_or_input_reference(self):
        directory = self.flow / "iterations/fixture/rounds/001"
        directory.mkdir(parents=True)
        for substitute in ("reference.png", ".design-flow/iterations/fixture/rounds/001/evidence.txt"):
            data = self.payload(directory)
            next(item for item in data["checks"] if item["name"] == "visual")["evidence"] = [substitute]
            with self.subTest(substitute=substitute), self.assertRaises(iteration.WorkflowError):
                iteration.validate_round(data, self.project, directory.parent.parent, 1, {"ref-1"})

    def test_dry_run_is_read_only_and_accepts_empty_reference_template(self):
        self.references.write_text('{"references":[]}', encoding="utf-8")
        before = {path.relative_to(self.project) for path in self.project.rglob("*")}
        output, errors = io.StringIO(), io.StringIO()
        with mock.patch.object(iteration.legacy, "preflight", return_value="codex"), \
             mock.patch.object(iteration, "execute_round") as execute, \
             redirect_stdout(output), redirect_stderr(errors):
            code = iteration.main(["--project", str(self.project), "--executor", "cli", "--dry-run"])
        self.assertEqual(code, 0)
        self.assertEqual(before, {path.relative_to(self.project) for path in self.project.rglob("*")})
        execute.assert_not_called()
        self.assertEqual(errors.getvalue(), "")
        self.assertIn("--sandbox workspace-write", output.getvalue())

    def test_empty_reference_list_runs_on_design_md_and_completes(self):
        self.references.write_text('{"references":[]}', encoding="utf-8")
        def hook(result, command, prompt, round_dir):
            result["references"] = []
        code, state, series = self.run_with([set()], hook=hook)
        self.assertEqual((code, state["status"]), (0, "completed"))
        self.assertEqual(json.loads((series / "inputs/references.json").read_text()), {"references": []})
        for command, *_ in self.calls:
            self.assertFalse(any(item.startswith("--image=") for item in command))

    def test_conversation_executor_does_not_require_codex_roles(self):
        shutil.rmtree(self.project / ".codex")
        output, errors = io.StringIO(), io.StringIO()
        with mock.patch.object(iteration.legacy, "preflight", return_value="codex"), \
             redirect_stdout(output), redirect_stderr(errors):
            code = iteration.main(["--project", str(self.project), "--dry-run"])
        self.assertEqual(code, 0, errors.getvalue())
        self.assertIn("当前对话担任主控", output.getvalue())
        self.assertIn(".design-flow/roles/", (MODULE_PATH.parent / "iteration.md").read_text(encoding="utf-8"))
        with mock.patch.object(iteration.legacy, "preflight", return_value="codex"), \
             mock.patch.object(iteration.legacy, "check_codex_agents", side_effect=REAL_CODEX_CHECK) as check, \
             redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            code = iteration.main(["--project", str(self.project), "--executor", "cli", "--dry-run"])
        self.assertEqual(code, 3)
        check.assert_called_once()

    def test_process_failure_releases_lock_and_preserves_round_record(self):
        with mock.patch.object(iteration.legacy, "preflight", return_value="codex"), \
             mock.patch.object(iteration, "snapshot_project", side_effect=self.fake_snapshot), \
             mock.patch.object(iteration, "execute_round", side_effect=iteration.RoundFailure("process_failed", 3, "fixture failed")), \
             redirect_stdout(io.StringIO()):
            code = iteration.main(["--project", str(self.project), "--executor", "cli"])
        state = json.loads(next((self.flow / "iterations").glob("*/loop.json")).read_text())
        self.assertEqual((code, state["status"]), (3, "process_failed"))
        self.assertEqual(state["current_round"], 1)
        self.assertIn("source_snapshot", state["rounds"][0])
        self.assertFalse((self.flow / "run.lock").exists())

    def test_fewer_failures_with_a_regression_does_not_replace_best_round(self):
        code, state, _ = self.run_with([{"visual", "responsive"}, {"build"}], ["--max-rounds", "2"])
        self.assertEqual((code, state["status"], state["current_round"]), (2, "budget_exhausted", 2))
        self.assertEqual(state["best_round"], 1)
        self.assertEqual(state["best_metric"], [0, 2, 0])
        self.assertEqual(state["rounds"][1]["metric"], [0, 1, 0])

    def test_total_time_budget_counts_initial_snapshot_and_prevents_launch(self):
        clock = {"now": 0.0}
        def slow_snapshot(project, destination):
            result = self.fake_snapshot(project, destination)
            clock["now"] += 2.0
            return result
        with mock.patch.object(iteration.legacy, "preflight", return_value="codex"), \
             mock.patch.object(iteration.time, "monotonic", side_effect=lambda: clock["now"]), \
             mock.patch.object(iteration, "snapshot_project", side_effect=slow_snapshot), \
             mock.patch.object(iteration, "execute_round") as execute, \
             redirect_stdout(io.StringIO()):
            code = iteration.main(["--project", str(self.project), "--executor", "cli", "--max-seconds", "1"])
        state = json.loads(next((self.flow / "iterations").glob("*/loop.json")).read_text())
        self.assertEqual((code, state["status"], state["current_round"]), (2, "budget_exhausted", 0))
        execute.assert_not_called()
        self.assertFalse((self.flow / "run.lock").exists())

    def test_round_timeout_terminates_subprocess(self):
        round_dir = self.flow / "timeout-round"
        round_dir.mkdir()
        command = [sys.executable, "-c", "import time; time.sleep(30)"]
        with self.assertRaises(iteration.RoundFailure) as caught:
            iteration.execute_round(command, "fixture", self.project, round_dir, 0.03)
        self.assertEqual(caught.exception.status, "timed_out")
        self.assertEqual(caught.exception.code, 124)

    def test_frozen_prompt_substitution_never_reprocesses_inserted_values(self):
        template = "\n".join("{{" + key + "}}" for key in sorted(iteration.PLACEHOLDERS))
        values = {key: 'path "quoted" {{RUN_ID}} $value' for key in iteration.PLACEHOLDERS}
        rendered = iteration.render_prompt(template, values)
        self.assertEqual([json.loads(line) for line in rendered.splitlines()], [values[key] for key in sorted(iteration.PLACEHOLDERS)])

    def test_execute_uses_real_argv_without_shell(self):
        round_dir = self.flow / "process-round"
        round_dir.mkdir()
        fake = self.project / "fake_codex.py"
        fake.write_text("import json, sys\nprint(json.dumps({'argv':sys.argv[1:], 'prompt':sys.stdin.read()}))\n", encoding="utf-8")
        command = iteration.build_command("codex", self.project, self.flow / "iteration.schema.json", round_dir,
                                          "model; echo no-shell", [self.image])
        command = [sys.executable, str(fake)] + command[1:]
        with mock.patch.object(iteration.subprocess, "Popen", wraps=subprocess.Popen) as popen:
            iteration.execute_round(command, "fixture prompt", self.project, round_dir, 2)
        actual = json.loads((round_dir / "events.jsonl").read_text())
        self.assertIn("--image=" + str(self.image), actual["argv"])
        self.assertIn("--model=model; echo no-shell", actual["argv"])
        self.assertEqual(actual["prompt"], "fixture prompt")
        self.assertFalse(popen.call_args.kwargs.get("shell", False))

    def test_controller_captures_once_and_rejects_changed_browser_evidence(self):
        round_dir = self.flow / "rounds/001"
        round_dir.mkdir(parents=True)
        codex = """
from pathlib import Path
import sys, time
directory = Path(sys.argv[1])
assert sys.stdin.read() == "fixture prompt"
(directory / "browser.request").write_text("this content is ignored")
while not (directory / "browser-check.json").exists():
    time.sleep(0.02)
(directory / "browser.request").touch()
time.sleep(0.35)
"""
        helper = b"""
import sys
from pathlib import Path
path = Path(sys.argv[1]) / "result.txt"
with path.open("x") as f:
    f.write("browser check fixture")
"""
        captured = iteration.execute_round(
            [sys.executable, "-c", codex, str(round_dir)], "fixture prompt", self.project,
            round_dir, 5, browser=([sys.executable, "-"], helper),
        )
        self.assertEqual(captured["status"], "captured")
        self.assertEqual(captured, json.loads((round_dir / "browser-check.json").read_text()))
        evidence = round_dir / "evidence/browser/result.txt"
        data = {"checks": [{"name": "interaction", "status": "passed",
                           "evidence": [evidence.relative_to(self.project).as_posix()]}]}
        iteration.validate_browser(data, self.project, round_dir, captured)
        with self.assertRaises(iteration.WorkflowError):
            iteration.validate_browser(data, self.project, round_dir, None)
        evidence.write_text("replaced")
        with self.assertRaises(iteration.WorkflowError):
            iteration.validate_browser(data, self.project, round_dir, captured)

    @unittest.skipUnless(shutil.which("git"), "Git is required for desktop preflight")
    def test_default_dry_run_previews_desktop_handoff_without_cli_or_writes(self):
        subprocess.run(["git", "init", "-q", str(self.project)], check=True, capture_output=True)
        before = set(self.project.rglob("*"))
        output = io.StringIO()
        with mock.patch.object(iteration.shutil, "which", wraps=shutil.which) as which, redirect_stdout(output):
            code = iteration.main(["--project", str(self.project), "--dry-run"])
        self.assertEqual(code, 0)
        which.assert_called_once_with("git")
        self.assertEqual(before, set(self.project.rglob("*")))
        self.assertIn("desktop-handoff.json", output.getvalue())
        self.assertIn("desktop-result.json", output.getvalue())
        self.assertNotIn("--output-last-message", output.getvalue())

    @unittest.skipUnless(shutil.which("git"), "Git is required for desktop snapshot integration")
    def test_default_desktop_handoff_integrates_across_two_rounds(self):
        subprocess.run(["git", "init", "-q", str(self.project)], check=True, capture_output=True)
        command = [sys.executable, str(MODULE_PATH), "--project", str(self.project),
                   "--max-rounds", "2", "--round-seconds", "10"]
        root = self.flow / "iterations"
        source = self.project / "app.jsx"
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            for number in (1, 2):
                deadline = time.monotonic() + 5
                pattern = f"*/rounds/{number:03d}/desktop-handoff.json"
                handoff_path = next(root.glob(pattern), None)
                while handoff_path is None and process.poll() is None and time.monotonic() < deadline:
                    time.sleep(0.02)
                    handoff_path = next(root.glob(pattern), None)
                self.assertIsNotNone(handoff_path, f"missing handoff for round {number}")
                handoff = json.loads(handoff_path.read_text())
                round_dir = handoff_path.parent
                self.assertEqual(handoff["round"], number)
                self.assertEqual(handoff["run_id"], round_dir.parents[1].name)
                self.assertTrue((self.project / handoff["schema"]).is_file())
                prompt = (self.project / handoff["prompt"]).read_text()
                self.assertIn("当前对话担任主控", prompt)
                if number == 2:
                    self.assertIn("rounds/001/result.json", prompt)
                self.assertTrue((self.flow / "run.lock").exists())
                source.write_text(f"// simulated desktop source round {number}")
                submission = self.project / handoff["submission"]
                result = self.payload(round_dir, {"visual"} if number == 1 else set())
                draft = submission.with_suffix(".tmp")
                draft.write_text(json.dumps(result))
                draft.replace(submission)
            output, errors = process.communicate(timeout=5)
        finally:
            if process.poll() is None:
                process.kill()
            process.communicate()
        self.assertEqual(process.returncode, 0, output + errors)
        self.assertEqual(output.count("桌面轮次交接"), 2)
        state_path = next(root.glob("*/loop.json"))
        state = json.loads(state_path.read_text())
        self.assertEqual((state["executor"], state["status"], state["best_round"]), ("desktop", "completed", 2))
        for row in state["rounds"]:
            self.assertIsNone(row["command"])
            round_dir = (self.project / row["handoff"]).parent
            self.assertEqual(json.loads((round_dir / "result.json").read_text()),
                             json.loads((round_dir / "desktop-result.json").read_text()))
            saved = self.project / row["source_directory"] / "files/app.jsx"
            self.assertEqual(saved.read_text(), f"// simulated desktop source round {row['round']}")
        self.assertFalse((self.flow / "run.lock").exists())

    @unittest.skipUnless(shutil.which("git"), "Git is required for workspace snapshot integration")
    def test_workspace_handoff_keeps_reference_evidence_and_snapshots_outside_checkout(self):
        for module in ("iterate.py", "run.py", "source_snapshot.py"):
            shutil.copyfile(MODULE_PATH.parent / module, self.flow / module)
        checkout_temp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(checkout_temp.cleanup)
        checkout = Path(checkout_temp.name).resolve()
        subprocess.run(["git", "init", "-q", str(checkout)], check=True, capture_output=True)
        (checkout / "app.js").write_text("// project fixture\n", encoding="utf-8")
        entry = self.project / "projects/web0"
        entry.parent.mkdir()
        entry.symlink_to(checkout, target_is_directory=True)
        workspace = self.flow / "projects/web0"
        workspace.mkdir(parents=True)
        for source in (self.flow / "brief.md", self.references, self.image):
            shutil.copyfile(source, workspace / source.name)
        root = workspace / "iterations"
        command = [sys.executable, str(self.flow / "iterate.py"), "--workspace-project", "web0",
                   "--max-rounds", "1", "--round-seconds", "10", "--snapshot-max-mib", "200"]
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            deadline = time.monotonic() + 5
            handoff_path = next(root.glob("*/rounds/001/desktop-handoff.json"), None)
            while handoff_path is None and process.poll() is None and time.monotonic() < deadline:
                time.sleep(0.02)
                handoff_path = next(root.glob("*/rounds/001/desktop-handoff.json"), None)
            self.assertIsNotNone(handoff_path)
            handoff = json.loads(handoff_path.read_text())
            self.assertEqual(handoff["project"], str(checkout))
            self.assertEqual(handoff["workspace"], str(workspace))
            self.assertTrue((workspace / handoff["schema"]).is_file())
            prompt = (workspace / handoff["prompt"]).read_text()
            self.assertIn(str(checkout), prompt)
            self.assertIn(str(workspace), prompt)
            result = self.payload(handoff_path.parent, output_root=workspace)
            submission = workspace / handoff["submission"]
            draft = submission.with_suffix(".tmp")
            draft.write_text(json.dumps(result))
            draft.replace(submission)
            output, errors = process.communicate(timeout=5)
        finally:
            if process.poll() is None:
                process.kill()
            process.communicate()

        self.assertEqual(process.returncode, 0, output + errors)
        series = handoff_path.parents[2]
        state = json.loads((series / "loop.json").read_text())
        self.assertEqual((state["status"], state["snapshot_max_mib"]), ("completed", 200))
        frozen_ref = json.loads((series / "inputs/references.json").read_text())["references"][0]
        self.assertEqual((workspace / frozen_ref["source"]).read_bytes(), PNG_FIXTURE)
        for snapshot in (series / "start-source", workspace / state["rounds"][0]["source_directory"]):
            self.assertEqual((snapshot / "files/app.js").read_text(), "// project fixture\n")
        self.assertEqual({path.name for path in checkout.iterdir()}, {".git", "app.js"})

    def test_desktop_timeout_snapshots_only_after_stop_acknowledgment(self):
        root = self.flow / "iterations"
        for acknowledge in (True, False):
            with self.subTest(acknowledge=acknowledge):
                existing = set(root.glob("*/loop.json"))
                elapsed = 0.0

                def advance(seconds):
                    nonlocal elapsed
                    elapsed += seconds
                    if acknowledge:
                        for stop in root.glob("*/rounds/001/desktop-stop.json"):
                            if stop.parents[2] / "loop.json" not in existing:
                                self.assertTrue((self.flow / "run.lock").exists())
                                stop.with_name("desktop-stopped").touch()

                with mock.patch.object(iteration.legacy, "preflight", return_value="codex"), \
                     mock.patch.object(iteration, "snapshot_project", side_effect=self.fake_snapshot), \
                     mock.patch.object(iteration.time, "monotonic", side_effect=lambda: elapsed), \
                     mock.patch.object(iteration.time, "sleep", side_effect=advance), \
                     redirect_stdout(io.StringIO()):
                    code = iteration.main(["--project", str(self.project), "--executor", "desktop", "--round-seconds", "1"])
                state_path, = set(root.glob("*/loop.json")) - existing
                state = json.loads(state_path.read_text())
                self.assertEqual((code, state["status"], state["current_round"]), (124, "timed_out", 1))
                self.assertEqual("source_snapshot" in state["rounds"][0], acknowledge)
                self.assertEqual("未收到桌面停写确认" in state["reason"], not acknowledge)
                self.assertFalse((self.flow / "run.lock").exists())

    @unittest.skipUnless(shutil.which("git"), "Git is required for source snapshot integration")
    def test_real_git_snapshot_and_fake_cli_integrate_across_two_rounds(self):
        subprocess.run(["git", "init", "-q", str(self.project)], check=True, capture_output=True)
        fake = self.project / "fake_codex.py"
        fake.write_text('''import base64, json, pathlib, sys
args = sys.argv[1:]
project = pathlib.Path(args[args.index("-C") + 1])
output = pathlib.Path(args[args.index("--output-last-message") + 1])
round_dir, series = output.parent, output.parents[2]
number = int(round_dir.name)
sys.stdin.read()
assert any(item.startswith("--image=") for item in args)
for name in ("design-contract.md", "acceptance.md", "reference-analysis.md"):
    path = series / name
    if not path.exists(): path.write_text("fixed baseline " + name)
source = project / "src/app.ts"
source.parent.mkdir(exist_ok=True)
source.write_text("// simulated source round " + str(number))
proof = round_dir / "evidence.txt"
proof.write_text("simulated proof")
screenshot = round_dir / "evidence/visual/fixture.png"
screenshot.parent.mkdir(parents=True)
screenshot.write_bytes(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jV5kAAAAASUVORK5CYII="))
paths = [proof.relative_to(project).as_posix(), screenshot.relative_to(project).as_posix()]
names = ("build", "interaction", "responsive", "visual", "accessibility")
failed = {"visual"} if number == 1 else set()
data = {
 "run_id":series.name, "round":number, "status":"reviewed", "summary":"simulated round",
 "artifacts":[(series / name).relative_to(project).as_posix() for name in ("design-contract.md", "acceptance.md", "reference-analysis.md")],
 "checks":[{"name":name,"status":"failed" if name in failed else "passed","evidence":paths,"detail":"fixture"} for name in names],
 "agents":[{"name":name,"thread_id":"fake-"+name,"result":"fixture"} for name in ("design_architect","frontend_builder","visual_reviewer","qa_reviewer")],
 "criteria":[{"id":name,"description":"Fixed " + name,"category":name,"priority":"major","status":"failed" if name in failed else "passed","evidence":paths,"detail":"fixture"} for name in names],
 "issues":[{"id":"gap","criterion_id":"visual","description":"gap","suggestion":"fix","evidence":paths}] if failed else [],
 "references":[{"id":"ref-1","status":"examined","evidence":paths,"detail":"fixture"}],
 "unresolved":["visual gap"] if failed else []}
output.write_text(json.dumps(data))
print(json.dumps({"type":"fixture.completed","round":number}))
''', encoding="utf-8")
        real_builder = iteration.build_command
        def fake_builder(*args):
            return [sys.executable, str(fake)] + real_builder(*args)[1:]
        with mock.patch.object(iteration.legacy, "preflight", return_value="codex"), \
             mock.patch.object(iteration, "build_command", side_effect=fake_builder), \
             redirect_stdout(io.StringIO()):
            code = iteration.main(["--project", str(self.project), "--executor", "cli", "--max-rounds", "2"])
        state_path = next((self.flow / "iterations").glob("*/loop.json"))
        state, series = json.loads(state_path.read_text()), state_path.parent
        self.assertEqual((code, state["status"], state["best_round"]), (0, "completed", 2))
        for number in (1, 2):
            saved = series / "rounds" / f"{number:03d}" / "source/files/src/app.ts"
            self.assertEqual(saved.read_text(), "// simulated source round " + str(number))
            manifest = series / "rounds" / f"{number:03d}" / "source/manifest.json"
            self.assertTrue(manifest.is_file())
        self.assertFalse((self.flow / "run.lock").exists())

    def test_iterate_does_not_require_legacy_orchestrator_files(self):
        (self.flow / "orchestrator.md").unlink()
        (self.flow / "result.schema.json").unlink()
        code, state, _ = self.run_with([set()])
        self.assertEqual((code, state["status"]), (0, "completed"))

    def test_design_dir_seeds_baseline_and_allows_skipping_round1_architect(self):
        design_dir = self.project / ".design-flow/designs/demo"
        design_dir.mkdir(parents=True)
        for name in iteration.BASELINE_FILES:
            (design_dir / name).write_text(f"pre-approved {name}\n", encoding="utf-8")

        def hook(result, command, prompt, round_dir):
            self.assertIn("--design-dir", prompt)
            result["agents"] = [a for a in result["agents"] if a["name"] != "design_architect"]

        code, state, series = self.run_with([set()], ["--design-dir", ".design-flow/designs/demo"], hook=hook)
        self.assertEqual((code, state["status"], state["design_dir"]), (0, "completed", ".design-flow/designs/demo"))
        for name in iteration.BASELINE_FILES:
            self.assertEqual((series / name).read_text(encoding="utf-8"), f"pre-approved {name}\n")
            self.assertEqual((series / "inputs/design-seed" / name).read_text(encoding="utf-8"), f"pre-approved {name}\n")


if __name__ == "__main__":
    unittest.main()
