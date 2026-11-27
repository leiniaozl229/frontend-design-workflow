#!/usr/bin/env python3
"""Launch one native Codex workflow; validate its reported result, not its truth."""

from __future__ import annotations

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import signal
import subprocess
import sys
import uuid

try:
    import tomllib
except ModuleNotFoundError:
    # Only the Codex CLI path reads TOML; conversation-driven iterations run on Python 3.9+.
    tomllib = None


ROLES = {"design_architect", "frontend_builder", "visual_reviewer", "qa_reviewer"}
CHECKS = {"build", "interaction", "responsive", "visual", "accessibility"}
RESULT_KEYS = {
    "run_id", "status", "summary", "repair_rounds", "artifacts",
    "checks", "agents", "unresolved",
}


class WorkflowError(ValueError):
    """An actionable configuration or result error."""


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def checked_object(value, keys: set[str], label: str) -> dict:
    if not isinstance(value, dict) or set(value) != keys:
        raise WorkflowError(f"{label} 的字段必须恰为：{', '.join(sorted(keys))}")
    return value


def strings(value, label: str) -> list[str]:
    if not isinstance(value, list) or any(not isinstance(x, str) for x in value):
        raise WorkflowError(f"{label} 必须为字符串数组。")
    return value


def evidence_file(value: str, project: Path) -> Path:
    if not value.strip() or Path(value).is_absolute():
        raise WorkflowError(f"证据或产物必须使用项目内相对路径：{value!r}")
    path = (project / value).resolve()
    if not path.is_relative_to(project) or not path.is_file() or path.stat().st_size == 0:
        raise WorkflowError(f"证据或产物不存在、为空，或超出项目目录：{value!r}")
    return path


def validate_result(data, project: Path, run_dir: Path, run_id: str) -> None:
    """Check types, terminal conditions and file presence; never grade screenshots."""
    checked_object(data, RESULT_KEYS, "运行结果")
    if data["run_id"] != run_id or not isinstance(data["run_id"], str):
        raise WorkflowError("结果 run_id 与本次运行不匹配。")
    if data["status"] not in ("completed", "blocked", "needs_input"):
        raise WorkflowError("结果 status 无效。")
    if not isinstance(data["summary"], str):
        raise WorkflowError("summary 必须为字符串。")
    if type(data["repair_rounds"]) is not int or not 0 <= data["repair_rounds"] <= 2:
        raise WorkflowError("repair_rounds 必须为 0 到 2 的整数。")
    unresolved = strings(data["unresolved"], "unresolved")
    artifacts = {evidence_file(x, project) for x in strings(data["artifacts"], "artifacts")}
    if not isinstance(data["checks"], list) or not isinstance(data["agents"], list):
        raise WorkflowError("checks 和 agents 必须为数组。")

    found_checks = set()
    for check in data["checks"]:
        checked_object(check, {"name", "status", "evidence", "detail"}, "检查项")
        name = check["name"]
        if not isinstance(name, str) or name not in CHECKS or name in found_checks:
            raise WorkflowError("检查项 name 无效或重复。")
        found_checks.add(name)
        if check["status"] not in ("passed", "failed", "not_run") or not isinstance(check["detail"], str):
            raise WorkflowError(f"检查项 {name} 的 status 或 detail 无效。")
        paths = strings(check["evidence"], f"{name}.evidence")
        for path in paths:
            evidence_file(path, project)
        if data["status"] == "completed" and (check["status"] != "passed" or not paths):
            raise WorkflowError(f"completed 要求 {name} 已通过且具备证据文件。")

    found_roles = set()
    for agent in data["agents"]:
        checked_object(agent, {"name", "thread_id", "result"}, "智能体记录")
        if not isinstance(agent["name"], str) or agent["name"] not in ROLES:
            raise WorkflowError("智能体 name 无效。")
        if not isinstance(agent["thread_id"], str) or not isinstance(agent["result"], str):
            raise WorkflowError("智能体 thread_id 与 result 必须为字符串。")
        if agent["thread_id"].strip() and agent["result"].strip():
            found_roles.add(agent["name"])

    if data["status"] == "completed":
        required = {run_dir / "design-contract.md", run_dir / "acceptance.md"}
        if found_checks != CHECKS or found_roles != ROLES or unresolved or not required <= artifacts:
            raise WorkflowError("completed 要求五类检查、四个角色记录、设计契约与验收文档齐全，且无未解决问题。")


@contextmanager
def project_lock(path: Path):
    """Create an exclusive lock; never remove a lock owned by another run."""
    token = uuid.uuid4().hex
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        raise WorkflowError(f"已有工作流锁：{path}。确认原运行已结束后，再手动移除失效锁。")
    identity = os.fstat(fd)
    try:
        os.write(fd, f"{token}\npid={os.getpid()}\n".encode())
        yield
    finally:
        try:
            current = path.lstat()
            if (current.st_dev, current.st_ino) == (identity.st_dev, identity.st_ino):
                with path.open("r", encoding="utf-8") as handle:
                    same_owner = handle.readline().strip() == token
                if same_owner:
                    path.unlink()
        except FileNotFoundError:
            pass
        finally:
            os.close(fd)


def load_brief(project: Path, brief_arg: str) -> Path:
    if not project.is_dir():
        raise WorkflowError(f"项目目录不存在：{project}")
    flow = (project / ".design-flow").resolve()
    if not flow.is_relative_to(project):
        raise WorkflowError(".design-flow 必须位于项目目录内。")
    brief = Path(brief_arg)
    brief = (brief if brief.is_absolute() else project / brief).resolve()
    if not brief.is_file() or brief.stat().st_size == 0:
        raise WorkflowError(f"需求文件不存在或为空：{brief}")
    return brief


def check_codex_agents(project: Path) -> None:
    """The Codex CLI launches roles by name, so they must be installed in the project."""
    if tomllib is None:
        raise WorkflowError("Codex CLI 执行需要 Python 3.11 或更高版本（读取 .codex 配置使用标准库 tomllib）。")
    config_file = project / ".codex/config.toml"
    with config_file.open("rb") as handle:
        config = tomllib.load(handle)
    agent_settings = config.get("agents", {})
    if not isinstance(agent_settings, dict):
        raise WorkflowError(".codex/config.toml 中的 agents 必须为 TOML 表。")
    if agent_settings.get("enabled") is False:
        raise WorkflowError("项目配置禁用了 agents；请在当前允许的配置中启用多智能体。")
    names = set()
    for path in sorted((project / ".codex/agents").glob("*.toml")):
        with path.open("rb") as handle:
            agent = tomllib.load(handle)
        if not all(isinstance(agent.get(key), str) and agent[key].strip()
                   for key in ("name", "description", "developer_instructions")):
            raise WorkflowError(f"自定义角色缺少有效的 name、description 或 developer_instructions：{path}")
        if agent["name"] in names:
            raise WorkflowError(f"自定义角色 name 重复：{agent['name']}")
        names.add(agent["name"])
    if not ROLES <= names:
        raise WorkflowError(f"缺少自定义角色：{', '.join(sorted(ROLES - names))}")


def load_inputs(project: Path, brief_arg: str) -> tuple[Path, str, Path]:
    brief = load_brief(project, brief_arg)
    check_codex_agents(project)
    flow = (project / ".design-flow").resolve()
    template = (flow / "orchestrator.md").read_text(encoding="utf-8")
    for placeholder in ("{{BRIEF_PATH}}", "{{RUN_DIR}}", "{{RUN_ID}}"):
        if placeholder not in template:
            raise WorkflowError(f"orchestrator.md 缺少占位符 {placeholder}")
    schema = flow / "result.schema.json"
    with schema.open(encoding="utf-8") as handle:
        if not isinstance(json.load(handle), dict):
            raise WorkflowError("result.schema.json 必须为 JSON 对象。")
    return brief, template, schema


def preflight(project: Path, dry_run: bool, *, require_codex: bool = True) -> str:
    problems = []
    codex = shutil.which("codex") if require_codex else None
    git = shutil.which("git")
    if require_codex and not codex:
        problems.append("未找到 codex；请先安装并登录 Codex CLI。")
    if not git:
        problems.append("未找到 git；请先安装 Git。")
    else:
        try:
            result = subprocess.run([git, "-C", str(project), "rev-parse", "--show-toplevel"],
                                    capture_output=True, text=True, timeout=10, check=False)
            if result.returncode or Path(result.stdout.strip()).resolve() != project:
                problems.append("--project 必须指向一个 Git 仓库根目录；请选择现有仓库，或自行初始化项目。")
        except (OSError, subprocess.TimeoutExpired) as error:
            problems.append(f"无法检查 Git 仓库：{error}")
    if problems:
        if not dry_run:
            raise WorkflowError("\n".join(problems))
        print("仅预览；实际启动前需要处理：\n" + "\n".join(problems), file=sys.stderr)
    return codex or "codex"


def build_command(codex: str, project: Path, schema: Path, run_dir: Path, model: str | None) -> list[str]:
    command = [codex, "exec", "--sandbox", "workspace-write", "--json",
               "--output-schema", str(schema), "--output-last-message", str(run_dir / "summary.json"),
               "-C", str(project)]
    if model:
        command.append(f"--model={model}")
    return command + ["-"]


def write_state(run_dir: Path, state: dict) -> None:
    temporary = run_dir / ".runner.json.tmp"
    temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(run_dir / "runner.json")


def stop_process(process: subprocess.Popen) -> None:
    """Terminate the session's whole process group on POSIX, including descendants."""
    try:
        if os.name == "posix":
            os.killpg(process.pid, signal.SIGTERM)
        else:
            process.terminate()
    except ProcessLookupError:
        pass
    try:
        process.wait(timeout=3)
    except subprocess.TimeoutExpired:
        pass
    try:
        if os.name == "posix":
            os.killpg(process.pid, signal.SIGKILL)
        elif process.poll() is None:
            process.kill()
    except ProcessLookupError:
        pass
    process.wait()
    if process.stdin:
        try:
            process.stdin.close()
        except OSError:
            pass


def execute(command: list[str], prompt: str, project: Path, run_dir: Path, run_id: str, timeout: int) -> int:
    state = {"run_id": run_id, "project": str(project), "status": "launching",
             "started_at": utc_now(), "ended_at": None, "command": command,
             "returncode": None, "reason": ""}
    write_state(run_dir, state)
    (run_dir / "prompt.txt").write_text(prompt, encoding="utf-8")
    print(f"运行目录：{run_dir}", flush=True)
    process = None
    code = 3
    try:
        with (run_dir / "events.jsonl").open("w", encoding="utf-8") as events, \
             (run_dir / "stderr.log").open("w", encoding="utf-8") as errors:
            process = subprocess.Popen(command, cwd=project, stdin=subprocess.PIPE,
                                       stdout=events, stderr=errors, text=True, encoding="utf-8",
                                       start_new_session=(os.name == "posix"))
            state["status"] = "running"
            write_state(run_dir, state)
            process.communicate(input=prompt, timeout=timeout)
            state["returncode"] = process.returncode
        if process.returncode != 0:
            state.update(status="process_failed", reason="Codex 进程失败；查看 stderr.log 和 events.jsonl。")
        else:
            try:
                data = json.loads((run_dir / "summary.json").read_text(encoding="utf-8"))
                validate_result(data, project, run_dir, run_id)
            except (OSError, ValueError, TypeError) as error:
                state.update(status="invalid_result", reason=str(error))
            else:
                state.update(status=data["status"], reason=data["summary"])
                code = 0 if data["status"] == "completed" else 2
    except subprocess.TimeoutExpired:
        if process:
            stop_process(process)
        state.update(status="timed_out", reason=f"达到 {timeout} 秒运行上限。")
        code = 124
    except KeyboardInterrupt:
        if process:
            stop_process(process)
        state.update(status="interrupted", reason="用户中断；已保留本次日志和产物。")
        code = 130
    except OSError as error:
        if process and process.poll() is None:
            stop_process(process)
        state.update(status="process_failed", reason=str(error))
    finally:
        state["ended_at"] = utc_now()
        if process:
            state["returncode"] = process.returncode
        write_state(run_dir, state)
    print(f"结果：{state['status']}。{state['reason']}")
    return code


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="启动 Codex 前端设计工作流；默认不会发布或提交代码。")
    parser.add_argument("--brief", default=".design-flow/brief.md", help="需求文件，相对 --project 或绝对路径")
    parser.add_argument("--project", default=".", help="Git 项目根目录；默认当前目录")
    parser.add_argument("--dry-run", action="store_true", help="仅验证输入并展示命令与提示词")
    parser.add_argument("--timeout", type=int, default=1800, help="单次执行超时秒数，默认 1800")
    parser.add_argument("--model", help="显式选择模型；省略时继承用户当前 Codex 配置")
    args = parser.parse_args(argv)
    if args.timeout <= 0:
        parser.error("--timeout 必须大于 0")
    try:
        project = Path(args.project).resolve()
        brief, template, schema = load_inputs(project, args.brief)
        codex = preflight(project, args.dry_run)
        run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:8]
        run_dir = (project / ".design-flow/runs" / run_id).resolve()
        if not run_dir.is_relative_to(project):
            raise WorkflowError("运行目录必须位于项目目录内。")
        values = {"BRIEF_PATH": str(brief), "RUN_DIR": run_dir.relative_to(project).as_posix(),
                  "RUN_ID": run_id}
        prompt = re.sub(r"\{\{(BRIEF_PATH|RUN_DIR|RUN_ID)\}\}",
                        lambda match: json.dumps(values[match.group(1)], ensure_ascii=False), template)
        command = build_command(codex, project, schema, run_dir, args.model)
        if args.dry_run:
            print("命令预览（真实执行使用参数数组）：\n" + shlex.join(command))
            print("\n主控提示词：\n" + prompt)
            return 0
        with project_lock(project / ".design-flow/run.lock"):
            run_dir.mkdir(parents=True, exist_ok=False)
            return execute(command, prompt, project, run_dir, run_id, args.timeout)
    except (OSError, ValueError, TypeError) as error:
        print(f"无法运行：{error}", file=sys.stderr)
        return 3


if __name__ == "__main__":
    sys.exit(main())
