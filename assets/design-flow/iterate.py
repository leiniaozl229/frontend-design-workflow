#!/usr/bin/env python3
"""Bounded, reference-driven Codex iterations. No model calls occur in dry-run."""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import time
from urllib.parse import urlsplit
import uuid

# Importing helper modules must not create files during a read-only preview.
sys.dont_write_bytecode = True


def sibling_module(name: str):
    spec = importlib.util.spec_from_file_location("design_flow_" + name, Path(__file__).with_name(name + ".py"))
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


legacy = sibling_module("run")
WorkflowError = legacy.WorkflowError
CHECKS = legacy.CHECKS
ROLES = legacy.ROLES
PRIORITIES = ("blocker", "major", "minor")
BASELINE_FILES = ("design-contract.md", "acceptance.md", "reference-analysis.md")
PLACEHOLDERS = {
    "BRIEF_PATH", "REFERENCES_PATH", "RUN_DIR", "ROUND_DIR", "RUN_ID",
    "ROUND_NUMBER", "PREVIOUS_RESULT", "HISTORY_PATH", "FIXES_PER_ROUND",
}
RESULT_FIELDS = {
    "run_id", "round", "status", "summary", "artifacts", "checks", "agents",
    "criteria", "issues", "references", "unresolved",
}
DESKTOP_POLL_SECONDS = 0.25
DESKTOP_STOP_GRACE_SECONDS = 30


class RoundFailure(WorkflowError):
    def __init__(self, status: str, code: int, reason: str, *, snapshot_safe: bool = True):
        super().__init__(reason)
        self.status, self.code = status, code
        self.snapshot_safe = snapshot_safe


def text_value(value, label: str, nonempty: bool = False) -> str:
    if not isinstance(value, str) or (nonempty and not value.strip()):
        raise WorkflowError(f"{label} 必须为{'非空' if nonempty else ''}字符串。")
    return value


def enum_value(value, choices, label: str) -> str:
    if not isinstance(value, str) or value not in choices:
        raise WorkflowError(f"{label} 无效，应为 {', '.join(choices)}。")
    return value


def unique_rows(value, keys: set[str], id_key: str, label: str) -> dict:
    if not isinstance(value, list):
        raise WorkflowError(f"{label} 必须为数组。")
    rows = {}
    for item in value:
        legacy.checked_object(item, keys, label)
        key = text_value(item[id_key], label + "." + id_key, True)
        if key in rows:
            raise WorkflowError(f"{label} 的 {id_key} 重复：{key}")
        rows[key] = item
    return rows


def relative(path: Path, project: Path) -> str:
    return path.relative_to(project).as_posix()


def inside_file(project: Path, value: str) -> Path:
    return legacy.evidence_file(text_value(value, "文件路径", True), project)


def evidence(value, project: Path, label: str, required: bool = False) -> list[str]:
    paths = legacy.strings(value, label)
    if required and not paths:
        raise WorkflowError(f"{label} 缺少实际证据文件。")
    for item in paths:
        inside_file(project, item)
    return paths


def supported_image(path: Path) -> bool:
    suffix = path.suffix.lower()
    with path.open("rb") as handle:
        header = handle.read(16)
    return ((suffix == ".png" and header.startswith(b"\x89PNG\r\n\x1a\n")) or
            (suffix in (".jpg", ".jpeg") and header.startswith(b"\xff\xd8\xff")) or
            (suffix == ".webp" and header.startswith(b"RIFF") and header[8:12] == b"WEBP"))


def load_references(project: Path, path: Path, allow_empty: bool = False) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    legacy.checked_object(data, {"references"}, "参考清单")
    refs = unique_rows(data["references"], {"id", "kind", "source", "mode", "target", "focus", "notes"}, "id", "参考")
    if not refs and not allow_empty:
        raise WorkflowError("请在 references.json 中提供至少一个参考图片或竞品 URL。")
    for ref_id, ref in refs.items():
        if not re.fullmatch(r"[A-Za-z0-9_-]+", ref_id):
            raise WorkflowError(f"参考 ID 只能使用字母、数字、下划线或连字符：{ref_id}")
        enum_value(ref["kind"], ("image", "url"), "参考 kind")
        enum_value(ref["mode"], ("baseline", "reproduce", "inspiration", "competitor"), "参考 mode")
        if ref["mode"] == "baseline" and ref["kind"] != "image":
            raise WorkflowError(f"基线参考必须是页面截图文件：{ref_id}")
        text_value(ref["target"], "参考 target", True)
        text_value(ref["notes"], "参考 notes")
        focus = legacy.strings(ref["focus"], "参考 focus")
        if not focus or any(not item.strip() for item in focus):
            raise WorkflowError("参考 focus 必须列出至少一个非空参考重点。")
        source = text_value(ref["source"], "参考 source", True)
        if ref["kind"] == "image":
            image = inside_file(project, source)
            if not supported_image(image):
                raise WorkflowError(f"图片需为文件签名匹配的 PNG、JPEG 或 WEBP：{source}")
        else:
            url = urlsplit(source)
            if (url.scheme not in ("http", "https") or not url.hostname or
                    url.username is not None or url.password is not None or
                    any(char.isspace() for char in source)):
                raise WorkflowError(f"参考 URL 必须是不含账号信息的 http(s) 地址：{ref_id}")
    return list(refs.values())


def digest(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def directory_hashes(directory: Path) -> dict[str, str]:
    if directory.is_symlink() or not directory.is_dir():
        raise WorkflowError("冻结输入目录不存在或被替换为软链接。")
    result = {}
    for path in sorted(directory.rglob("*")):
        if path.is_symlink():
            raise WorkflowError("冻结输入目录中出现软链接。")
        if path.is_file():
            result[path.relative_to(directory).as_posix()] = digest(path)
    return result


def assert_frozen(directory: Path, hashes: dict[str, str]) -> None:
    if directory_hashes(directory) != hashes:
        raise WorkflowError("冻结输入发生变化；请保留当前记录并启动新的需求周期。")


def load_design_dir(output_root: Path, value: str) -> tuple[Path, dict[str, Path]]:
    if not value.strip() or Path(value).is_absolute():
        raise WorkflowError(f"--design-dir 必须使用证据根目录内的相对路径：{value!r}")
    directory = (output_root / value).resolve()
    if not directory.is_relative_to(output_root) or not directory.is_dir():
        raise WorkflowError(f"--design-dir 必须指向证据根目录内已存在的设计目录：{value!r}")
    seeded: dict[str, Path] = {}
    for name in ("design-contract.md", "acceptance.md"):
        candidate = (directory / name).resolve()
        if not candidate.is_relative_to(directory) or not candidate.is_file() or candidate.stat().st_size == 0:
            raise WorkflowError(f"--design-dir 缺少非空的 {name}：{directory}")
        seeded[name] = candidate
    ref_analysis = (directory / "reference-analysis.md").resolve()
    if ref_analysis.is_relative_to(directory) and ref_analysis.is_file() and ref_analysis.stat().st_size > 0:
        seeded["reference-analysis.md"] = ref_analysis
    return directory, seeded


def freeze_inputs(project: Path, series: Path, brief: Path, refs_path: Path,
                  refs: list[dict], template_path: Path, schema_path: Path, *,
                  design_seed: dict[str, Path] | None = None) -> dict:
    directory = series / "inputs"
    directory.mkdir()
    shutil.copyfile(brief, directory / "brief.md")
    shutil.copyfile(refs_path, directory / "references.original.json")
    shutil.copyfile(template_path, directory / "iteration.md")
    shutil.copyfile(schema_path, directory / "iteration.schema.json")
    if design_seed:
        seed_dir = directory / "design-seed"
        seed_dir.mkdir()
        for name, src in design_seed.items():
            shutil.copyfile(src, seed_dir / name)
            shutil.copyfile(src, series / name)
    normalized, images = [], []
    for ref in refs:
        item = dict(ref)
        if ref["kind"] == "image":
            source = inside_file(project, ref["source"])
            dest = directory / (ref["id"] + source.suffix.lower())
            shutil.copyfile(source, dest)
            item["source"] = relative(dest, project)
            images.append(dest)
        normalized.append(item)
    (directory / "references.json").write_text(
        json.dumps({"references": normalized}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    manifest = {"original_brief": str(brief), "original_references": str(refs_path),
                "files": directory_hashes(directory)}
    (directory / "input-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {"directory": directory, "brief": directory / "brief.md", "references": directory / "references.json",
            "template": directory / "iteration.md", "schema": directory / "iteration.schema.json",
            "images": images, "hashes": directory_hashes(directory)}


def render_prompt(template: str, values: dict, *, project: Path | None = None,
                  workspace: Path | None = None) -> str:
    for key in PLACEHOLDERS:
        if "{{" + key + "}}" not in template:
            raise WorkflowError(f"iteration.md 缺少占位符 {key}。")
    pattern = r"\{\{(" + "|".join(sorted(PLACEHOLDERS)) + r")\}\}"
    prompt = re.sub(pattern, lambda match: json.dumps(values[match.group(1)], ensure_ascii=False), template)
    if workspace is not None:
        prompt = f"""## 本轮业务项目与证据根目录

- 业务项目根目录：{json.dumps(str(project), ensure_ascii=False)}
- 证据根目录：{json.dumps(str(workspace), ensure_ascii=False)}

读取业务项目的 AGENTS.md、DESIGN.md（如有）与源码。以业务项目根目录运行 Git、构建和开发服务，并把源码改动限定在业务项目内。
以证据根目录解析参考图片、运行目录、交接文件和结果 JSON 中的相对路径。设计文档、报告和截图写入指定的本次运行目录。
委派时告知每个角色这两个目录及各自允许写入的路径。部分工具以工作台为当前目录，运行业务命令时须显式指定工作目录。

{prompt}"""
    return prompt


def build_command(codex: str, project: Path, schema: Path, round_dir: Path,
                  model: str | None, images: list[Path]) -> list[str]:
    command = [codex, "exec", "--sandbox", "workspace-write", "--json", "--output-schema", str(schema),
               "--output-last-message", str(round_dir / "result.json"), "-C", str(project)]
    if model:
        command.append("--model=" + model)
    command.extend("--image=" + str(path) for path in images)
    return command + ["-"]


def browser_handoff(output_root: Path, round_dir: Path) -> str:
    directory = relative(round_dir, output_root)
    return f"""

## 本轮浏览器验收交接

外层控制器已启用由操作者指定的浏览器检查。主控在实现者停写、构建完成后，用空文件
`{directory}/browser.request` 发出一次采证请求。仅需 `touch` 此文件。
等待 `{directory}/browser-check.json` 写出，届时检查进程已经退出。
浏览器脚本和地址由控制器配置。主控与全部子智能体均禁止自行联网访问预览、启动浏览器或尝试备用浏览器。
独立视觉和功能审查者读取 `{directory}/evidence/browser/` 的当轮实际页面截图与交互记录。视觉审查者必须实际打开图片。
将浏览器证据直接列入 checks 的 evidence。浏览器检查运行完成后，依据实际证据逐项判定，可以报告产品失败。
若检查无法启动或一次采证未覆盖必要操作，相关条目标为 not_run 并说明缺口。运行受工具阻塞时返回 blocked。
不要修改浏览器产物、浏览器检查脚本、依赖或 dist 来改变证据。子智能体的任务说明必须包含本段交接约束。
"""


def design_handoff(output_root: Path, design_dir: Path, seeded_files: list[str], preseeded_all: bool) -> str:
    source = relative(design_dir, output_root)
    files_text = "、".join(f"`{name}`" for name in seeded_files)
    skip_note = (
        "三份基准文档已完整继承，首轮可直接按该契约进入实现与独立双审查，无需重复调用 `design_architect`（确需补充解释时仍可调用）。"
        if preseeded_all else
        "本周期仍缺少 `reference-analysis.md`，首轮请先补齐参考分析并与既有契约核对一致，再进入实现与双审查。"
    )
    return f"""

## 已继承的纯设计产物（`--design-dir`）

本周期已从 `{source}` 继承并冻结已定稿设计文件：{files_text}（已复制到本周期根目录与 `inputs/design-seed/`）。
{skip_note}
保留既有设计方向与验收边界，不在首轮擅自推翻已确认方案。
"""


def desktop_handoff(output_root: Path, round_dir: Path) -> str:
    directory = relative(round_dir, output_root)
    return f"""

## 本轮桌面执行交接

本轮由当前 Codex 桌面聊天担任主控。直接调用本聊天的原生子智能体工具，按本轮角色要求委派。
读取 `{directory}/desktop-handoff.json` 取得冻结 schema、提交路径、停止信号和截止时间。
子智能体全部完成、源码停写且证据落盘后，将相同的最终 JSON 先写入本轮临时文件，再原子重命名到
`{directory}/desktop-result.json`。控制器校验并写入正式结果。提交后保持源码停写，等待下一轮交接或终态。
整个周期结束后，再在当前聊天向用户汇总结果。

等待子智能体和浏览器采证时，定期检查 `{directory}/desktop-stop.json` 和截止时间。收到停止信号
或到达截止时间后，停止本轮所有仍在运行的子智能体，待其停止后用空文件
`{directory}/desktop-stopped` 确认。若当前聊天无法调用所需角色，按本轮 schema 提交 blocked。
"""


def publish_json(path: Path, data: dict) -> None:
    temporary = path.with_name("." + path.name + ".tmp")
    with temporary.open("x", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    temporary.replace(path)


def request_desktop_stop(round_dir: Path, failure: RoundFailure) -> RoundFailure:
    ack = round_dir / "desktop-stopped"
    deadline = time.monotonic() + DESKTOP_STOP_GRACE_SECONDS
    try:
        publish_json(round_dir / "desktop-stop.json", {"status": failure.status, "reason": str(failure)})
        print(f"请停止桌面子智能体并确认停写：{ack}", flush=True)
        while True:
            if not ack.is_symlink() and ack.is_file() and ack.stat().st_size == 0:
                return failure
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            time.sleep(min(DESKTOP_POLL_SECONDS, remaining))
    except (OSError, KeyboardInterrupt):
        pass
    return RoundFailure(failure.status, failure.code, f"{failure} 未收到桌面停写确认，本轮源码快照未保存。",
                        snapshot_safe=False)


def collect_browser(command: list[str], source: bytes, project: Path, round_dir: Path,
                    directory: Path, timeout: float, *, output_root: Path | None = None) -> dict:
    if directory.resolve() != directory or any(directory.iterdir()):
        raise WorkflowError("浏览器证据目录已被替换或提前写入。")
    with (directory / "runner.log").open("xb") as log:
        proc = subprocess.Popen([*command, str(directory)], cwd=project, stdin=subprocess.PIPE,
                                stdout=log, stderr=subprocess.STDOUT, start_new_session=(os.name == "posix"))
        try:
            proc.communicate(input=source, timeout=timeout)
            status = {"status": "captured" if proc.returncode == 0 else "unavailable",
                      "exit_code": proc.returncode}
        except subprocess.TimeoutExpired:
            legacy.stop_process(proc)
            status = {"status": "unavailable", "error": "浏览器检查超时。"}
        except KeyboardInterrupt:
            legacy.stop_process(proc)
            raise
    status["evidence_directory"] = relative(directory, output_root or project)
    status["files"] = directory_hashes(directory)
    temporary = round_dir / ".browser-check.tmp"
    with temporary.open("x", encoding="utf-8") as handle:
        json.dump(status, handle, ensure_ascii=False, indent=2)
    temporary.replace(round_dir / "browser-check.json")
    print(f"第 {int(round_dir.name)} 轮浏览器检查：{status['status']}。", flush=True)
    return status


def execute_desktop_round(prompt: str, project: Path, round_dir: Path, timeout: float,
                          browser: tuple[list[str], bytes] | None = None, *,
                          workspace: Path | None = None) -> dict | None:
    deadline = time.monotonic() + timeout
    series = round_dir.parent.parent
    prompt_path = round_dir / "prompt.txt"
    handoff = round_dir / "desktop-handoff.json"
    submission = round_dir / "desktop-result.json"
    request = round_dir / "browser.request"
    evidence_dir = round_dir / "evidence/browser"
    prompt_path.write_text(prompt, encoding="utf-8")
    if browser:
        evidence_dir.mkdir(parents=True)
    wall_deadline = datetime.now(timezone.utc) + timedelta(seconds=max(0, deadline - time.monotonic()))
    output_root = workspace or project
    metadata = {
        "run_id": series.name,
        "round": int(round_dir.name),
        "prompt": relative(prompt_path, output_root),
        "schema": relative(series / "inputs/iteration.schema.json", output_root),
        "submission": relative(submission, output_root),
        "stop_request": relative(round_dir / "desktop-stop.json", output_root),
        "stopped": relative(round_dir / "desktop-stopped", output_root),
        "deadline": wall_deadline.isoformat(timespec="milliseconds"),
    }
    if workspace is not None:
        metadata.update(project=str(project), workspace=str(workspace))
    browser_result = None
    try:
        publish_json(handoff, metadata)
        print(f"桌面轮次交接：{handoff}", flush=True)
        while (remaining := deadline - time.monotonic()) > 0:
            if browser and browser_result is None and request.is_file() and not request.is_symlink():
                browser_result = collect_browser(*browser, project, round_dir, evidence_dir, remaining,
                                                 output_root=output_root)
                continue
            if submission.is_symlink() or (submission.exists() and not submission.is_file()):
                raise RoundFailure("invalid_result", 3, "桌面轮次结果必须为本轮目录下的普通文件。")
            if submission.is_file():
                return browser_result
            time.sleep(min(DESKTOP_POLL_SECONDS, remaining))
        failure = RoundFailure("timed_out", 124, f"本轮达到 {timeout:.2f} 秒执行上限（受单轮及剩余总预算共同限制）。")
    except KeyboardInterrupt:
        failure = RoundFailure("interrupted", 130, "用户中断，已保留本轮记录。")
    except RoundFailure as error:
        failure = error
    except (OSError, WorkflowError) as error:
        failure = RoundFailure("process_failed", 3, str(error))
    if handoff.is_file():
        failure = request_desktop_stop(round_dir, failure)
    raise failure


def execute_round(command: list[str], prompt: str, project: Path, round_dir: Path, timeout: float,
                  browser: tuple[list[str], bytes] | None = None) -> dict | None:
    (round_dir / "prompt.txt").write_text(prompt, encoding="utf-8")
    directory = round_dir / "evidence/browser"
    request = round_dir / "browser.request"
    if browser:
        directory.mkdir(parents=True)
    deadline = time.monotonic() + timeout
    process = None
    browser_result = None
    try:
        with (round_dir / "events.jsonl").open("w", encoding="utf-8") as events, \
             (round_dir / "stderr.log").open("w", encoding="utf-8") as errors:
            process = subprocess.Popen(command, cwd=project, stdin=subprocess.PIPE, stdout=events, stderr=errors,
                                       text=True, encoding="utf-8", start_new_session=(os.name == "posix"))
            payload = prompt
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise subprocess.TimeoutExpired(command, timeout)
                if browser and browser_result is None and request.is_file() and not request.is_symlink():
                    browser_result = collect_browser(*browser, project, round_dir, directory, remaining)
                    continue
                try:
                    process.communicate(input=payload, timeout=min(remaining, 0.25) if browser else remaining)
                    break
                except subprocess.TimeoutExpired:
                    if not browser:
                        raise
                    payload = None
        if process.returncode:
            raise RoundFailure("process_failed", 3, f"Codex 退出码 {process.returncode}；查看本轮日志。")
        return browser_result
    except subprocess.TimeoutExpired:
        if process:
            legacy.stop_process(process)
        raise RoundFailure("timed_out", 124, f"本轮达到 {timeout:.2f} 秒执行上限（受单轮及剩余总预算共同限制）。")
    except KeyboardInterrupt:
        if process:
            legacy.stop_process(process)
        raise RoundFailure("interrupted", 130, "用户中断，已保留本轮记录。")
    except OSError as error:
        if process and process.poll() is None:
            legacy.stop_process(process)
        raise RoundFailure("process_failed", 3, str(error)) from error
    except WorkflowError:
        if process and process.poll() is None:
            legacy.stop_process(process)
        raise


def validate_browser(data: dict, project: Path, round_dir: Path, browser_result: dict | None) -> None:
    directory = round_dir / "evidence/browser"
    if browser_result:
        assert_frozen(directory, browser_result["files"])
    for item in data["checks"]:
        if item["status"] != "passed" or item["name"] not in {"visual", "responsive", "interaction", "accessibility"}:
            continue
        if not browser_result or browser_result["status"] != "captured":
            raise WorkflowError("浏览器检查未采证，不能声明浏览器类别通过。")
        paths = [inside_file(project, path) for path in item["evidence"]]
        if item["name"] in {"visual", "responsive"}:
            paths = [path for path in paths if supported_image(path)]
        if not any(path.is_relative_to(directory) and path.name != "runner.log" for path in paths):
            raise WorkflowError(f"{item['name']} 通过需要引用本轮控制器采集的浏览器证据。")


def validate_round(data, project: Path, series: Path, number: int, reference_ids: set[str], *,
                   allow_skip_architect: bool = False) -> list[dict]:
    legacy.checked_object(data, RESULT_FIELDS, "迭代结果")
    if not isinstance(data["run_id"], str) or data["run_id"] != series.name:
        raise WorkflowError("结果 run_id 不匹配。")
    if type(data["round"]) is not int or data["round"] != number:
        raise WorkflowError("结果 round 不匹配。")
    enum_value(data["status"], ("reviewed", "blocked", "needs_input"), "结果 status")
    text_value(data["summary"], "summary", True)
    legacy.strings(data["unresolved"], "unresolved")
    artifacts = {inside_file(project, item) for item in legacy.strings(data["artifacts"], "artifacts")}
    checks = unique_rows(data["checks"], {"name", "status", "evidence", "detail"}, "name", "checks")
    for name, check in checks.items():
        enum_value(name, CHECKS, "check.name")
        enum_value(check["status"], ("passed", "failed", "not_run"), "check.status")
        text_value(check["detail"], "check.detail")
        paths = evidence(check["evidence"], project, "check.evidence", check["status"] == "passed")
        if data["status"] == "reviewed" and name in {"visual", "responsive"} and check["status"] == "passed":
            evidence_dir = series / "rounds" / f"{number:03d}" / "evidence"
            if not any((image := inside_file(project, path)).is_relative_to(evidence_dir) and supported_image(image)
                       for path in paths):
                raise WorkflowError(f"{name} 通过需要本轮 evidence 目录内的 PNG、JPEG 或 WEBP 截图。")
    agents = unique_rows(data["agents"], {"name", "thread_id", "result"}, "name", "agents")
    for name, agent in agents.items():
        enum_value(name, ROLES, "agent.name")
        text_value(agent["thread_id"], "agent.thread_id", True)
        text_value(agent["result"], "agent.result", True)
    criteria = unique_rows(data["criteria"], {"id", "description", "category", "priority", "status", "evidence", "detail"}, "id", "criteria")
    for criterion in criteria.values():
        text_value(criterion["description"], "criterion.description", True)
        enum_value(criterion["category"], CHECKS, "criterion.category")
        enum_value(criterion["priority"], PRIORITIES, "criterion.priority")
        enum_value(criterion["status"], ("passed", "failed", "not_run"), "criterion.status")
        text_value(criterion["detail"], "criterion.detail")
        evidence(criterion["evidence"], project, "criterion.evidence", criterion["status"] == "passed")
    issues = unique_rows(data["issues"], {"id", "criterion_id", "description", "suggestion", "evidence"}, "id", "issues")
    for issue in issues.values():
        key = text_value(issue["criterion_id"], "issue.criterion_id", True)
        if key not in criteria or criteria[key]["status"] == "passed":
            raise WorkflowError("问题必须关联本轮尚未通过的验收条目。")
        text_value(issue["description"], "issue.description", True)
        text_value(issue["suggestion"], "issue.suggestion", True)
        evidence(issue["evidence"], project, "issue.evidence", True)
    references = unique_rows(data["references"], {"id", "status", "evidence", "detail"}, "id", "references")
    if set(references) != reference_ids:
        raise WorkflowError("references 必须覆盖输入参考的全部 ID，且不能新增 ID。")
    for ref in references.values():
        enum_value(ref["status"], ("examined", "unavailable"), "reference.status")
        text_value(ref["detail"], "reference.detail", True)
        evidence(ref["evidence"], project, "reference.evidence", ref["status"] == "examined")
    if data["status"] == "reviewed":
        expected_roles = ROLES - {"design_architect"} if (number > 1 or allow_skip_architect) else ROLES
        if set(checks) != CHECKS or not expected_roles <= set(agents):
            raise WorkflowError("reviewed 缺少五类检查或本轮需要的真实角色记录。")
        if {item["category"] for item in criteria.values()} != CHECKS:
            raise WorkflowError("reviewed 的验收条目必须覆盖五类检查。")
        if not {series / name for name in BASELINE_FILES} <= artifacts:
            raise WorkflowError("reviewed 必须列出设计、验收和参考分析三份基准文档。")
        for name, check in checks.items():
            all_passed = all(item["status"] == "passed" for item in criteria.values() if item["category"] == name)
            if (check["status"] == "passed") != all_passed:
                raise WorkflowError(f"{name} 总结与其验收条目状态不一致。")
    return sorted(({key: item[key] for key in ("id", "description", "category", "priority")}
                   for item in criteria.values()), key=lambda item: item["id"])


def progress(data: dict) -> tuple[tuple[int, int, int], set[str]]:
    metric = tuple(sum(item["priority"] == priority and item["status"] != "passed"
                       for item in data["criteria"]) for priority in PRIORITIES)
    passed = {item["id"] for item in data["criteria"] if item["status"] == "passed"}
    return metric, passed


def is_completed(data: dict) -> bool:
    return (data["status"] == "reviewed" and all(item["status"] == "passed" for item in data["checks"])
            and all(item["status"] == "passed" for item in data["criteria"])
            and all(item["status"] == "examined" for item in data["references"])
            and not data["issues"] and not data["unresolved"])


def snapshot_project(project: Path, destination: Path, **options) -> dict:
    return sibling_module("source_snapshot").snapshot_project(project, destination, **options)


def write_loop(series: Path, state: dict, started: float) -> None:
    state["elapsed_seconds"] = round(time.monotonic() - started, 3)
    temporary = series / ".loop.json.tmp"
    temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(series / "loop.json")
    lines = ["# 迭代记录", "", f"运行：{state['run_id']}", f"状态：{state['status']}",
             f"原因：{state['reason']}", f"当前轮次：{state['current_round']}；最佳已验证轮次：{state['best_round']}", "",
             "验收计数用于观察固定条目的进展，不是审美评分。代码快照仅保存文件，不自动回滚。", ""]
    for row in state["rounds"]:
        lines.extend([f"## 第 {row['round']} 轮", "", f"状态：{row['status']}；{row.get('summary', '')}",
                      f"结果：{row['result']}", f"未通过计数（blocker / major / minor）：{row.get('metric')}",
                      f"代码快照：{row.get('source_directory', '未保存')}", ""])
        for issue in row.get("issues", []):
            lines.append(f"- {issue['id']} / {issue['criterion_id']}：{issue['description']}；{issue['suggestion']}")
        for item in row.get("unresolved", []):
            lines.append("- 未解决：" + item)
        lines.append("")
    (series / "history.md").write_text("\n".join(lines), encoding="utf-8")


def prompt_values(output_root: Path, series: Path, round_dir: Path, frozen: dict, number: int,
                  previous: Path | None, history: Path | None, fixes: int) -> dict:
    return {"BRIEF_PATH": str(frozen["brief"]), "REFERENCES_PATH": str(frozen["references"]),
            "RUN_DIR": relative(series, output_root), "ROUND_DIR": relative(round_dir, output_root),
            "RUN_ID": series.name, "ROUND_NUMBER": number,
            "PREVIOUS_RESULT": relative(previous, output_root) if previous else None,
            "HISTORY_PATH": relative(history, output_root) if history else None, "FIXES_PER_ROUND": fixes}


def run_series(args, project: Path, series: Path, codex: str, brief: Path, refs_path: Path,
               refs: list[dict], template_path: Path, schema_path: Path, history: Path | None,
               browser: tuple[list[str], bytes] | None, *, workspace: Path | None = None,
               design_dir: Path | None = None, design_seed: dict[str, Path] | None = None) -> int:
    started = time.monotonic()
    desktop = args.executor == "desktop"
    output_root = workspace or project
    preseeded_all = bool(design_seed and set(BASELINE_FILES) <= set(design_seed))
    snapshot_options = {}
    if workspace is not None:
        snapshot_options["output_root"] = workspace
    if args.snapshot_max_mib is not None:
        snapshot_options["max_total_bytes"] = args.snapshot_max_mib * 1024**2
    state = {"run_id": series.name, "project": str(project), "executor": args.executor,
             "status": "initializing", "reason": "",
             "started_at": legacy.utc_now(), "ended_at": None, "elapsed_seconds": 0,
             "budget": {"max_rounds": args.max_rounds, "max_seconds": args.max_seconds,
                        "round_seconds": args.round_seconds, "patience": args.patience,
                        "fixes_per_round": args.fixes_per_round},
             "current_round": 0, "best_round": None, "best_metric": None, "best_passed_ids": [],
             "stalled_count": 0, "rounds": [], "history": relative(history, output_root) if history else None}
    if design_dir is not None:
        state["design_dir"] = relative(design_dir, output_root)
    if workspace is not None:
        state["workspace"] = str(workspace)
    if args.snapshot_max_mib is not None:
        state["snapshot_max_mib"] = args.snapshot_max_mib
    code, definitions, baseline_hashes, previous = 3, None, None, None
    series.mkdir(parents=True, exist_ok=False)
    write_loop(series, state, started)
    print(f"迭代目录：{series}", flush=True)
    try:
        frozen = freeze_inputs(output_root, series, brief, refs_path, refs, template_path, schema_path,
                               design_seed=design_seed)
        state["input_hashes"] = frozen["hashes"]
        state["start_source"] = snapshot_project(project, series / "start-source", **snapshot_options)
        for number in range(1, args.max_rounds + 1):
            remaining = args.max_seconds - (time.monotonic() - started)
            if remaining <= 0:
                state.update(status="budget_exhausted", reason="总时间预算已用完，未启动下一轮。")
                code = 2
                break
            assert_frozen(frozen["directory"], frozen["hashes"])
            if baseline_hashes and any(digest(series / name) != value for name, value in baseline_hashes.items()):
                raise WorkflowError("冻结的基准文档发生变化。")
            round_dir = series / "rounds" / f"{number:03d}"
            round_dir.mkdir(parents=True)
            values = prompt_values(output_root, series, round_dir, frozen, number, previous, history, args.fixes_per_round)
            prompt = render_prompt(frozen["template"].read_text(encoding="utf-8"), values,
                                   project=project, workspace=workspace)
            if number == 1 and design_dir is not None and design_seed:
                prompt += design_handoff(output_root, design_dir, list(design_seed), preseeded_all)
            if browser:
                prompt += browser_handoff(output_root, round_dir)
            if desktop:
                prompt += desktop_handoff(output_root, round_dir)
                command = None
            else:
                command = build_command(codex, project, frozen["schema"], round_dir, args.model, frozen["images"])
            row = {"round": number, "status": "running", "result": relative(round_dir / "result.json", output_root),
                   "command": command, "started_at": legacy.utc_now(), "ended_at": None}
            if desktop:
                row["handoff"] = relative(round_dir / "desktop-handoff.json", output_root)
            state["rounds"].append(row)
            state.update(status="running", current_round=number)
            write_loop(series, state, started)
            print(f"第 {number}/{args.max_rounds} 轮，剩余总预算 {remaining:.0f} 秒。", flush=True)
            failure = None
            browser_result = None
            try:
                remaining = args.max_seconds - (time.monotonic() - started)
                if remaining <= 0:
                    raise RoundFailure("budget_exhausted", 2, "总时间预算已用完。")
                timeout = min(args.round_seconds, remaining)
                if desktop:
                    browser_result = execute_desktop_round(prompt, project, round_dir, timeout, browser,
                                                           workspace=workspace)
                else:
                    options = {"browser": browser} if browser else {}
                    browser_result = execute_round(command, prompt, project, round_dir, timeout, **options)
                if browser:
                    row["browser"] = browser_result
            except (RoundFailure, KeyboardInterrupt, OSError) as error:
                failure = error
            finally:
                if not isinstance(failure, RoundFailure) or failure.snapshot_safe:
                    try:
                        row["source_snapshot"] = snapshot_project(project, round_dir / "source", **snapshot_options)
                        row["source_directory"] = relative(round_dir / "source", output_root)
                    except (OSError, ValueError) as error:
                        row["snapshot_error"] = str(error)
                        if failure is None:
                            failure = RoundFailure("process_failed", 3, "无法保存本轮代码快照：" + str(error))
                else:
                    row["snapshot_error"] = str(failure)
                row["ended_at"] = legacy.utc_now()
            if failure:
                raise failure
            assert_frozen(frozen["directory"], frozen["hashes"])
            result_path = round_dir / "result.json"
            input_path = round_dir / "desktop-result.json" if desktop else result_path
            data = json.loads(input_path.read_text(encoding="utf-8"))
            current_definitions = validate_round(
                data, output_root, series, number, {ref["id"] for ref in refs},
                allow_skip_architect=(number == 1 and preseeded_all),
            )
            if browser:
                validate_browser(data, output_root, round_dir, browser_result)
            if baseline_hashes and any(digest(series / name) != value for name, value in baseline_hashes.items()):
                raise WorkflowError("智能体修改了已冻结的基准文档；停止本轮。")
            if definitions is not None and data["status"] == "reviewed" and current_definitions != definitions:
                raise WorkflowError("验收条目的 ID、描述、类别或优先级被修改；停止本轮。")
            if desktop:
                publish_json(result_path, data)
            row.update(status=data["status"], summary=data["summary"], issues=data["issues"], unresolved=data["unresolved"])
            previous = result_path
            if data["status"] != "reviewed":
                state.update(status=data["status"], reason=data["summary"])
                code = 2
                break
            if definitions is None:
                definitions = current_definitions
                baseline_hashes = {name: digest(series / name) for name in BASELINE_FILES}
                (series / "criteria-baseline.json").write_text(json.dumps(definitions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                state["baseline_hashes"] = baseline_hashes
            metric, passed = progress(data)
            row.update(metric=list(metric), passed_ids=sorted(passed))
            best_metric = state["best_metric"]
            improves = (best_metric is None or
                        (metric < tuple(best_metric) and set(state["best_passed_ids"]) <= passed))
            if improves:
                state.update(best_round=number, best_metric=list(metric), best_passed_ids=sorted(passed), stalled_count=0)
            else:
                state["stalled_count"] += 1
            write_loop(series, state, started)
            if is_completed(data):
                state.update(status="completed", best_round=number, best_metric=list(metric),
                             best_passed_ids=sorted(passed), stalled_count=0,
                             reason="固定验收条目全部通过，参考已检查，且没有未解决问题。")
                code = 0
                break
            if state["stalled_count"] >= args.patience:
                state.update(status="stalled", reason=f"连续 {args.patience} 轮没有改善固定验收结果；保留最佳轮次供复核。")
                code = 2
                break
        else:
            state.update(status="budget_exhausted", reason=f"已达到 {args.max_rounds} 轮上限，仍有验收项未完成。")
            code = 2
    except RoundFailure as error:
        state.update(status=error.status, reason=str(error))
        code = error.code
    except KeyboardInterrupt:
        state.update(status="interrupted", reason="用户中断，已保留记录与现有改动。")
        code = 130
    except (OSError, ValueError, TypeError) as error:
        state.update(status="invalid_result", reason=str(error))
        code = 3
    finally:
        state["ended_at"] = legacy.utc_now()
        if state["rounds"] and state["rounds"][-1]["status"] == "running":
            state["rounds"][-1].update(status=state["status"], summary=state["reason"])
        write_loop(series, state, started)
    print(f"结果：{state['status']}。{state['reason']}")
    return code


def workspace_paths(name: str) -> tuple[Path, Path, Path]:
    if not name or Path(name).name != name or name.casefold() in {".", "..", ".locks"}:
        raise WorkflowError("工作台项目名须为 projects/ 下的单个目录名，.locks 为保留名称。")
    workbench = Path(__file__).resolve().parents[1]
    entry = workbench / "projects" / name
    project = entry.resolve()
    workspace = workbench / ".design-flow/projects" / name
    if not project.is_dir():
        raise WorkflowError(f"请在工作台放置一个业务 Git 目录或指向它的软链接：{entry}")
    if workspace.resolve() != workspace or not workspace.is_dir():
        raise WorkflowError(f"请为该项目创建工作台内的真实资料目录：{workspace}")
    if workspace.is_relative_to(project) or project.is_relative_to(workspace.parent):
        raise WorkflowError("业务 Git 根目录和工作台的项目资料目录必须独立。")
    return workbench, project, workspace


def workspace_lock(workspace: Path, project: Path) -> Path:
    locks = workspace.parent / ".locks"
    if locks.resolve() != locks:
        raise WorkflowError("工作台锁目录不能是软链接。")
    locks.mkdir(exist_ok=True)
    # The same checkout may be registered under more than one project name.
    return locks / (hashlib.sha256(os.fsencode(project)).hexdigest() + ".lock")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="按需求与参考进行有预算的前端优化迭代。")
    target = parser.add_mutually_exclusive_group()
    target.add_argument("--project", default=".", help="已接入工作流的业务 Git 根目录（默认当前目录）")
    target.add_argument("--workspace-project", metavar="NAME",
                        help="桌面模式下运行工作台 projects/NAME 中的项目，输入与产物存放在 .design-flow/projects/NAME")
    parser.add_argument("--brief", help="需求文件，默认读取所选项目的 brief.md")
    parser.add_argument("--references", help="参考清单，默认读取所选项目的 references.json")
    parser.add_argument("--max-rounds", type=int, default=6)
    parser.add_argument("--max-seconds", type=int, default=10800,
                        help="整个迭代周期的总时间预算，单位为秒（默认 %(default)s）")
    parser.add_argument("--round-seconds", type=int, default=3600,
                        help="单轮执行时间上限，单位为秒（默认 %(default)s，受剩余总预算限制）")
    parser.add_argument("--patience", type=int, default=2)
    parser.add_argument("--fixes-per-round", type=int, default=3)
    parser.add_argument("--executor", choices=("desktop", "cli"), default="desktop",
                        help="desktop 将每轮交给当前 Codex 桌面聊天，cli 逐轮调用 Codex CLI（默认 %(default)s）")
    parser.add_argument("--model", help="为 CLI 执行指定模型")
    parser.add_argument("--browser-check", metavar="SCRIPT.mjs",
                        help="选择本地浏览器检查模块。控制器在当前权限下运行它，只接受本轮采证信号。")
    parser.add_argument("--design-dir", metavar="DIR",
                        help="继承纯设计阶段已定稿的设计目录（证据根目录内相对路径，至少含 design-contract.md 和 acceptance.md）")
    parser.add_argument("--history", help="证据根目录内的上一周期目录；新周期仍使用新的输入与预算")
    parser.add_argument("--snapshot-max-mib", type=int, metavar="MIB", help="本次运行每份源码快照的总量上限（默认 100 MiB）")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    if any(getattr(args, key) <= 0 for key in ("max_rounds", "max_seconds", "round_seconds", "patience", "fixes_per_round")):
        parser.error("轮次、时间、停滞和修复数量必须大于 0")
    if args.executor == "desktop" and args.model is not None:
        parser.error("桌面执行沿用当前聊天的模型；--model 适用于 CLI 执行。")
    if args.workspace_project is not None and args.executor != "desktop":
        parser.error("--workspace-project 用于在工作台的 Codex 桌面聊天中执行。")
    if args.snapshot_max_mib is not None and args.snapshot_max_mib <= 0:
        parser.error("--snapshot-max-mib 必须大于 0。")
    try:
        workspace = None
        if args.workspace_project is None:
            project = workflow_root = Path(args.project).resolve()
        else:
            workflow_root, project, workspace = workspace_paths(args.workspace_project)
        output_root = workspace or project
        flow = workflow_root / ".design-flow"
        run_root = workspace or flow
        brief_path = run_root / "brief.md" if args.brief is None else output_root / args.brief
        refs_path = (run_root / "references.json" if args.references is None
                     else output_root / args.references).resolve()
        brief = legacy.load_brief_and_agents(workflow_root, str(brief_path))
        refs = load_references(output_root, refs_path, args.dry_run)
        template_path, schema_path = flow / "iteration.md", flow / "iteration.schema.json"
        template = template_path.read_text(encoding="utf-8")
        if not isinstance(json.loads(schema_path.read_text(encoding="utf-8")), dict):
            raise WorkflowError("iteration.schema.json 必须为 JSON 对象。")
        design_dir, design_seed = (load_design_dir(output_root, args.design_dir)
                                   if args.design_dir else (None, None))
        history = None
        if args.history:
            history = (output_root / args.history).resolve()
            if not history.is_relative_to(output_root) or not history.is_dir() or not (history / "loop.json").is_file():
                raise WorkflowError("--history 必须指向证据根目录内具有 loop.json 的旧迭代目录。")
        browser = None
        if args.browser_check:
            script = inside_file(output_root, args.browser_check)
            node = shutil.which("node")
            if script.suffix != ".mjs" or not node:
                raise WorkflowError("--browser-check 需要证据根目录内的 .mjs 文件及可用的 Node.js。")
            browser = ([node, "--input-type=module", "-"], script.read_bytes())
        codex = legacy.preflight(project, args.dry_run, require_codex=args.executor == "cli")
        run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:8]
        series = (run_root / "iterations" / run_id).resolve()
        if not series.is_relative_to(output_root):
            raise WorkflowError("迭代目录必须位于证据根目录内。")
        round_dir = series / "rounds/001"
        preview = {"brief": brief, "references": refs_path}
        values = prompt_values(output_root, series, round_dir, preview, 1, None, history, args.fixes_per_round)
        prompt = render_prompt(template, values, project=project, workspace=workspace)
        if args.dry_run:
            if not refs:
                print("预览提示：正式运行前需要在参考清单中添加至少一个图片或 URL。", file=sys.stderr)
            if design_dir is not None and design_seed:
                preseeded_all = set(BASELINE_FILES) <= set(design_seed)
                prompt += design_handoff(output_root, design_dir, list(design_seed), preseeded_all)
            if browser:
                prompt += browser_handoff(output_root, round_dir)
            if args.executor == "desktop":
                print("桌面执行预览（正式运行会冻结输入，并等待当前聊天接手每轮交接）。")
                prompt += desktop_handoff(output_root, round_dir)
            else:
                images = [inside_file(project, ref["source"]) for ref in refs if ref["kind"] == "image"]
                command = build_command(codex, project, schema_path, round_dir, args.model, images)
                print("命令预览（正式运行会先复制并冻结输入）：\n" + shlex.join(command))
            print("\n主控提示词：\n" + prompt)
            return 0
        lock = workspace_lock(workspace, project) if workspace is not None else flow / "run.lock"
        with legacy.project_lock(lock):
            return run_series(args, project, series, codex, brief, refs_path, refs, template_path, schema_path,
                              history, browser, workspace=workspace, design_dir=design_dir, design_seed=design_seed)
    except KeyboardInterrupt:
        return 130
    except (OSError, ValueError, TypeError) as error:
        print(f"无法启动迭代：{error}", file=sys.stderr)
        return 3


if __name__ == "__main__":
    sys.exit(main())
