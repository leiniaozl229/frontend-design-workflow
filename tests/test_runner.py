"""Offline tests: never authenticate or call a real model."""

from contextlib import redirect_stdout
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock


RUNNER_PATH = Path(__file__).resolve().parents[1] / "assets/design-flow/run.py"
spec = importlib.util.spec_from_file_location("design_flow_runner", RUNNER_PATH)
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)
NEEDS_TOMLLIB = unittest.skipIf(runner.tomllib is None, "Codex CLI 执行路径需要 Python 3.11+ 的 tomllib")


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(self.temp.cleanup)
        self.project = Path(self.temp.name).resolve()
        self.flow = self.project / ".design-flow"
        self.flow.mkdir()
        self.run_id = "test-run"
        self.run_dir = self.flow / "runs" / self.run_id
        self.run_dir.mkdir(parents=True)
        for name in ("design-contract.md", "acceptance.md", "evidence.txt"):
            (self.run_dir / name).write_text("fixture evidence\n", encoding="utf-8")

    def result(self):
        relative = self.run_dir.relative_to(self.project).as_posix()
        return {
            "run_id": self.run_id, "status": "completed", "summary": "fixture complete",
            "repair_rounds": 0,
            "artifacts": [f"{relative}/design-contract.md", f"{relative}/acceptance.md"],
            "checks": [{"name": name, "status": "passed", "evidence": [f"{relative}/evidence.txt"],
                        "detail": "fixture check"} for name in sorted(runner.CHECKS)],
            "agents": [{"name": name, "thread_id": f"fixture-{name}", "result": "fixture task"}
                       for name in sorted(runner.ROLES)],
            "unresolved": [],
        }

    def validate(self, data):
        return runner.validate_result(data, self.project, self.run_dir, self.run_id)

    def prepare_config(self):
        (self.flow / "brief.md").write_text("A small frontend\n", encoding="utf-8")
        (self.flow / "orchestrator.md").write_text(
            "Brief {{BRIEF_PATH}}\nRun {{RUN_DIR}}\nID {{RUN_ID}}\n", encoding="utf-8")
        (self.flow / "result.schema.json").write_text('{"type":"object"}\n', encoding="utf-8")
        agents = self.project / ".codex/agents"
        agents.mkdir(parents=True)
        (agents.parent / "config.toml").write_text("[agents]\nenabled = true\n", encoding="utf-8")
        for name in runner.ROLES:
            (agents / f"{name}.toml").write_text(
                f'name = "{name}"\ndescription = "fixture"\ndeveloper_instructions = "fixture"\n',
                encoding="utf-8")

    def test_completed_requires_all_gates_and_real_files(self):
        self.validate(self.result())
        for mutation in (
            lambda d: d["checks"].pop(),
            lambda d: d["checks"][0].update(status="not_run"),
            lambda d: d["checks"][0].update(evidence=[]),
            lambda d: d["agents"].pop(),
            lambda d: d["agents"][0].update(thread_id=""),
            lambda d: d.update(unresolved=["still blocked"]),
            lambda d: d.update(repair_rounds=True),
            lambda d: d.update(run_id="another-run"),
            lambda d: d["artifacts"].pop(),
            lambda d: d.update(extra="not in schema"),
        ):
            data = self.result()
            mutation(data)
            with self.subTest(data=data), self.assertRaises(runner.WorkflowError):
                self.validate(data)
        (self.run_dir / "evidence.txt").write_text("", encoding="utf-8")
        with self.assertRaises(runner.WorkflowError):
            self.validate(self.result())

    def test_evidence_cannot_escape_project_or_use_absolute_path(self):
        for value in ("../outside.txt", str(self.run_dir / "evidence.txt"), ""):
            data = self.result()
            data["checks"][0]["evidence"] = [value]
            with self.subTest(value=value), self.assertRaises(runner.WorkflowError):
                self.validate(data)
        link = self.run_dir / "escaped-link"
        link.symlink_to(RUNNER_PATH)
        data = self.result()
        data["checks"][0]["evidence"] = [link.relative_to(self.project).as_posix()]
        with self.assertRaises(runner.WorkflowError):
            self.validate(data)

    def test_blocked_allows_missing_checks_but_rejects_bad_evidence(self):
        data = self.result()
        data.update(status="blocked", checks=[], agents=[], artifacts=[], unresolved=["browser unavailable"])
        self.validate(data)
        data["artifacts"] = ["missing.md"]
        with self.assertRaises(runner.WorkflowError):
            self.validate(data)

    def test_lock_rejects_concurrency_and_keeps_another_owners_lock(self):
        lock = self.flow / "run.lock"
        with runner.project_lock(lock):
            original = lock.read_text()
            with self.assertRaises(runner.WorkflowError):
                with runner.project_lock(lock):
                    self.fail("a second run acquired the lock")
            self.assertEqual(lock.read_text(), original)
        self.assertFalse(lock.exists())
        with runner.project_lock(lock):
            lock.unlink()
            lock.write_text("another-owner\n", encoding="utf-8")
        self.assertEqual(lock.read_text(), "another-owner\n")

    @NEEDS_TOMLLIB
    def test_dry_run_writes_nothing_and_preserves_prompt_path(self):
        self.prepare_config()
        special_brief = self.flow / 'brief "quoted" $value {{RUN_DIR}} {{RUN_ID}}.md'
        special_brief.write_text("Fixture\n", encoding="utf-8")
        before = {p.relative_to(self.project) for p in self.project.rglob("*")}
        output = io.StringIO()
        with mock.patch.object(runner, "preflight", return_value="codex"), redirect_stdout(output):
            code = runner.main(["--project", str(self.project), "--brief", str(special_brief), "--dry-run"])
        after = {p.relative_to(self.project) for p in self.project.rglob("*")}
        self.assertEqual(code, 0)
        self.assertEqual(before, after)
        self.assertIn(json.dumps(str(special_brief), ensure_ascii=False), output.getvalue())
        rendered_prompt = output.getvalue().split("主控提示词：\n", 1)[1]
        rendered_brief = rendered_prompt.splitlines()[0].removeprefix("Brief ")
        self.assertEqual(json.loads(rendered_brief), str(special_brief))

    @NEEDS_TOMLLIB
    def test_simulated_codex_success_uses_argv_and_validates_report(self):
        self.prepare_config()
        fake = self.project / "fake_codex.py"
        fake.write_text('''import json, pathlib, sys
args = sys.argv[1:]
project = pathlib.Path(args[args.index("-C") + 1])
output = pathlib.Path(args[args.index("--output-last-message") + 1])
relative = output.parent.relative_to(project).as_posix()
sys.stdin.read()
for name in ("design-contract.md", "acceptance.md", "evidence.txt"):
    (output.parent / name).write_text("simulated evidence\\n")
result = {
 "run_id": output.parent.name, "status": "completed", "summary": "simulated success", "repair_rounds": 0,
 "artifacts": [relative + "/design-contract.md", relative + "/acceptance.md"],
 "checks": [{"name": name, "status": "passed", "evidence": [relative + "/evidence.txt"], "detail": "fixture"}
            for name in ("build", "interaction", "responsive", "visual", "accessibility")],
 "agents": [{"name": name, "thread_id": "fake-" + name, "result": "fixture"}
            for name in ("design_architect", "frontend_builder", "visual_reviewer", "qa_reviewer")],
 "unresolved": []}
output.write_text(json.dumps(result))
print(json.dumps({"type": "thread.started", "thread_id": "fake"}))
''', encoding="utf-8")
        real_builder = runner.build_command
        def fake_builder(*args):
            command = real_builder(*args)
            return [sys.executable, str(fake)] + command[1:]
        unsafe_model = "test; echo SHOULD_NOT_EXECUTE"
        with mock.patch.object(runner, "preflight", return_value="codex"), \
             mock.patch.object(runner, "build_command", side_effect=fake_builder), \
             mock.patch.object(runner.subprocess, "Popen", wraps=subprocess.Popen) as popen, \
             redirect_stdout(io.StringIO()):
            code = runner.main(["--project", str(self.project), "--model", unsafe_model])
        self.assertEqual(code, 0)
        self.assertFalse(popen.call_args.kwargs.get("shell", False))
        self.assertIn("--model=" + unsafe_model, popen.call_args.args[0])
        self.assertFalse((self.flow / "run.lock").exists())
        states = list((self.flow / "runs").glob("*/runner.json"))
        self.assertEqual(len(states), 1)
        state = json.loads(states[0].read_text())
        self.assertEqual(state["status"], "completed")
        self.assertEqual(state["returncode"], 0)
        self.assertTrue((states[0].parent / "events.jsonl").stat().st_size)

    @NEEDS_TOMLLIB
    def test_process_failure_is_reported_and_lock_is_released(self):
        self.prepare_config()
        command = [sys.executable, "-c", "import sys; sys.exit(7)"]
        with mock.patch.object(runner, "preflight", return_value="codex"), \
             mock.patch.object(runner, "build_command", return_value=command), \
             redirect_stdout(io.StringIO()):
            code = runner.main(["--project", str(self.project)])
        self.assertEqual(code, 3)
        self.assertFalse((self.flow / "run.lock").exists())
        state_path = next((self.flow / "runs").glob("*/runner.json"))
        state = json.loads(state_path.read_text())
        self.assertEqual(state["status"], "process_failed")
        self.assertEqual(state["returncode"], 7)

    def test_codex_agent_check_reports_missing_roles_or_python(self):
        self.prepare_config()
        (self.project / ".codex/agents/qa_reviewer.toml").unlink()
        with mock.patch.object(runner, "tomllib", None), self.assertRaisesRegex(runner.WorkflowError, "3.11"):
            runner.check_codex_agents(self.project)
        if runner.tomllib is not None:
            with self.assertRaisesRegex(runner.WorkflowError, "qa_reviewer"):
                runner.check_codex_agents(self.project)

    def test_timeout_terminates_process_and_keeps_state(self):
        command = [sys.executable, "-c", "import time; time.sleep(60)"]
        with redirect_stdout(io.StringIO()):
            code = runner.execute(command, "fixture", self.project, self.run_dir, self.run_id, 0.05)
        state = json.loads((self.run_dir / "runner.json").read_text())
        self.assertEqual(code, 124)
        self.assertEqual(state["status"], "timed_out")
        self.assertIsNotNone(state["returncode"])
        self.assertNotEqual(state["returncode"], 0)


if __name__ == "__main__":
    unittest.main()
