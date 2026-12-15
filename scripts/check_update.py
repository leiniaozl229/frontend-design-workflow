#!/usr/bin/env python3
"""Lightweight, throttled update checker for the frontend-design-workflow skill."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.error import URLError
from urllib.request import Request, urlopen

# Avoid creating __pycache__ inside the skill directory.
sys.dont_write_bytecode = True

SKILL_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_VERSION_URL = "https://raw.githubusercontent.com/leiniaozl229/frontend-design-workflow/main/VERSION"
DEFAULT_TTL_SECONDS = 24 * 60 * 60
ERROR_TTL_SECONDS = 60 * 60
DEFAULT_TIMEOUT_SECONDS = 3.0
SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+$")
TAG_SEMVER_RE = re.compile(r"refs/tags/v?(\d+\.\d+\.\d+)$")


def parse_semver(version: str) -> tuple[int, int, int]:
    cleaned = version.strip().lstrip("v")
    if not SEMVER_RE.fullmatch(cleaned):
        raise ValueError(f"非法版本号：{version!r}")
    major, minor, patch = cleaned.split(".")
    return (int(major), int(minor), int(patch))


def load_local_version(skill_root: Path = SKILL_ROOT) -> str:
    version_file = skill_root / "VERSION"
    try:
        version = version_file.read_text(encoding="utf-8").strip()
    except OSError as error:
        raise ValueError(f"无法读取版本文件：{version_file}（{error}）") from error
    if not SEMVER_RE.fullmatch(version):
        raise ValueError(f"VERSION 必须是单行 x.y.z 版本号：{version_file}")
    return version


def _is_disabled_by_env() -> bool:
    raw = os.environ.get("FDW_NO_UPDATE_CHECK", "").strip().lower()
    return raw in {"1", "true", "yes", "on"}


def _default_cache_path(skill_root: Path) -> Path:
    override = os.environ.get("FDW_UPDATE_CACHE", "").strip()
    if override:
        return Path(override).expanduser()
    key = hashlib.sha256(str(skill_root.resolve()).encode("utf-8")).hexdigest()[:12]
    filename = f"update-check-{key}.json"
    candidates = [
        Path.home() / ".cache" / "frontend-design-workflow" / filename,
        Path(tempfile.gettempdir()) / "frontend-design-workflow" / filename,
    ]
    for path in candidates:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            if os.access(path.parent, os.W_OK):
                return path
        except OSError:
            continue
    return candidates[-1]


def _read_cache(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _write_cache(path: Path, payload: dict) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + f".tmp.{os.getpid()}")
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        tmp.replace(path)
    except OSError:
        pass


def _git_env() -> dict[str, str]:
    env = dict(os.environ)
    env["GIT_TERMINAL_PROMPT"] = "0"
    env.setdefault("GCM_INTERACTIVE", "never")
    return env


def _detect_git_remote(skill_root: Path, preferred: str | None) -> str | None:
    if not shutil.which("git") or not (skill_root / ".git").exists():
        return None
    try:
        proc = subprocess.run(
            ["git", "-C", str(skill_root), "remote"],
            capture_output=True,
            text=True,
            timeout=2.0,
            check=False,
            env=_git_env(),
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if proc.returncode != 0:
        return None
    remotes = [line.strip() for line in proc.stdout.splitlines() if line.strip()]
    if not remotes:
        return None
    if preferred:
        return preferred if preferred in remotes else None
    return "origin" if "origin" in remotes else remotes[0]


def _fetch_latest_from_git(target: str, *, skill_root: Path | None, timeout: float) -> tuple[str | None, str | None]:
    if not shutil.which("git"):
        return None, "未找到 git 命令"
    cmd = ["git"]
    if skill_root is not None:
        cmd.extend(["-C", str(skill_root)])
    cmd.extend(["ls-remote", "--tags", "--refs", target])
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
            env=_git_env(),
        )
    except subprocess.TimeoutExpired:
        return None, f"查询远端标签超时（>{timeout:g}s）"
    except OSError as error:
        return None, str(error)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip().splitlines()
        return None, detail[0] if detail else f"git ls-remote 退出码 {proc.returncode}"

    versions: list[tuple[tuple[int, int, int], str]] = []
    for line in proc.stdout.splitlines():
        parts = line.strip().split()
        if len(parts) < 2:
            continue
        match = TAG_SEMVER_RE.fullmatch(parts[1])
        if match:
            ver = match.group(1)
            versions.append((parse_semver(ver), ver))
    if not versions:
        return None, "远端未找到 vX.Y.Z 语义版本标签"
    versions.sort(key=lambda item: item[0])
    return versions[-1][1], None


def _fetch_latest_from_url(url: str, *, timeout: float) -> tuple[str | None, str | None]:
    req = Request(url, headers={"User-Agent": "frontend-design-workflow-update-check"})
    try:
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read(256).decode("utf-8", errors="replace").strip()
    except (URLError, TimeoutError, OSError, ValueError) as error:
        return None, str(error)
    if not SEMVER_RE.fullmatch(raw):
        return None, f"远端 VERSION 格式无效：{raw!r}"
    return raw, None


def _check_project_stamp(project: Path, current_version: str) -> dict | None:
    stamp_path = project / ".design-flow" / "version.json"
    if not stamp_path.is_file():
        return None
    try:
        data = json.loads(stamp_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {
            "path": str(stamp_path),
            "installed": None,
            "outdated": False,
            "error": "无法解析版本戳 JSON",
        }
    installed = data.get("version") if isinstance(data, dict) else None
    outdated = False
    if isinstance(installed, str) and SEMVER_RE.fullmatch(installed):
        outdated = parse_semver(installed) < parse_semver(current_version)
    return {
        "path": str(stamp_path),
        "installed": installed,
        "outdated": outdated,
    }


def check_for_updates(
    *,
    skill_root: Path = SKILL_ROOT,
    project: Path | None = None,
    remote: str | None = None,
    remote_url: str | None = None,
    version_url: str = DEFAULT_VERSION_URL,
    cache_file: Path | None = None,
    ttl: int = DEFAULT_TTL_SECONDS,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    force: bool = False,
) -> dict:
    current = load_local_version(skill_root)
    is_git_repo = (skill_root / ".git").exists()
    project_stamp = _check_project_stamp(project.resolve(), current) if project is not None else None

    if _is_disabled_by_env():
        return {
            "current": current,
            "latest": None,
            "status": "disabled",
            "update_available": False,
            "cached": False,
            "source": None,
            "is_git_repo": is_git_repo,
            "upgrade_command": None,
            "error": "已通过 FDW_NO_UPDATE_CHECK 禁用远端检查",
            "project_stamp": project_stamp,
        }

    detected_remote = None if remote_url else _detect_git_remote(skill_root, remote)
    if remote_url:
        source_kind, source_target = "git-url", remote_url
    elif detected_remote:
        source_kind, source_target = "git-remote", detected_remote
    else:
        source_kind, source_target = "version-url", version_url
    source_key = f"{source_kind}:{source_target}"

    resolved_cache = cache_file if cache_file is not None else _default_cache_path(skill_root)
    now = time.time()
    cached_entry = None if force else _read_cache(resolved_cache)

    latest: str | None = None
    error: str | None = None
    from_cache = False

    if cached_entry is not None and cached_entry.get("source") == source_key:
        checked_at = cached_entry.get("checked_at")
        cached_status = cached_entry.get("status")
        effective_ttl = ttl if cached_status == "ok" else min(ttl, ERROR_TTL_SECONDS)
        if isinstance(checked_at, (int, float)) and (now - checked_at) < effective_ttl:
            cached_latest = cached_entry.get("latest")
            if isinstance(cached_latest, str) and SEMVER_RE.fullmatch(cached_latest):
                latest = cached_latest
            error = cached_entry.get("error") if isinstance(cached_entry.get("error"), str) else None
            from_cache = True

    if not from_cache:
        if source_kind == "git-url":
            latest, error = _fetch_latest_from_git(source_target, skill_root=None, timeout=timeout)
        elif source_kind == "git-remote":
            latest, error = _fetch_latest_from_git(source_target, skill_root=skill_root, timeout=timeout)
        else:
            latest, error = _fetch_latest_from_url(source_target, timeout=timeout)

        _write_cache(
            resolved_cache,
            {
                "checked_at": now,
                "checked_at_iso": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "source": source_key,
                "status": "ok" if latest is not None else "unavailable",
                "latest": latest,
                "error": error,
            },
        )

    update_available = False
    status = "unavailable"
    if latest is not None:
        update_available = parse_semver(latest) > parse_semver(current)
        status = "update_available" if update_available else "up_to_date"

    upgrade_command: str | None = None
    if update_available:
        if is_git_repo:
            pull_remote = detected_remote or "origin"
            upgrade_command = f"git -C {skill_root} pull {pull_remote}"
        else:
            upgrade_command = "从仓库重新拉取最新 frontend-design-workflow 目录覆盖本地副本"

    return {
        "current": current,
        "latest": latest,
        "status": status,
        "update_available": update_available,
        "cached": from_cache,
        "source": source_key,
        "is_git_repo": is_git_repo,
        "upgrade_command": upgrade_command,
        "error": error,
        "project_stamp": project_stamp,
    }


def format_report(result: dict, *, quiet: bool, project: Path | None = None) -> str:
    lines: list[str] = []
    current = result["current"]
    latest = result["latest"]
    status = result["status"]

    if status == "update_available":
        cmd = result.get("upgrade_command")
        lines.append(
            f"[有更新] frontend-design-workflow 发现新版本 v{latest}（当前 v{current}）；升级方式：{cmd}"
        )
    elif not quiet:
        if status == "up_to_date":
            cache_note = "（缓存）" if result.get("cached") else ""
            lines.append(f"[最新] frontend-design-workflow 当前已是最新版本 v{current}{cache_note}")
        elif status == "disabled":
            lines.append(f"[跳过] frontend-design-workflow v{current}（{result.get('error')}）")
        else:
            reason = result.get("error") or "无法连接远端"
            lines.append(f"[未检查] frontend-design-workflow v{current}（跳过远端版本检查：{reason}）")

    stamp = result.get("project_stamp")
    if stamp and stamp.get("outdated"):
        target_arg = str(project.resolve()) if project is not None else "<项目路径>"
        lines.append(
            f"[项目待升级] {stamp['path']} 当前为 v{stamp['installed']}，低于 Skill v{current}；"
            f"运行：python3 {SKILL_ROOT / 'scripts' / 'setup_workflow.py'} --mode full --target {target_arg} --force"
        )
    elif not quiet and stamp and stamp.get("installed"):
        lines.append(f"[项目一致] {stamp['path']} 已对齐 v{stamp['installed']}")

    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="检查 frontend-design-workflow Skill 是否有新版本（默认 24 小时缓存节流）。")
    parser.add_argument("--project", type=Path, help="可选：同时检查目标项目 .design-flow/version.json 是否落后于当前 Skill")
    parser.add_argument("--quiet", action="store_true", help="仅在发现更新或项目版本戳落后时输出提示，否则静默")
    parser.add_argument("--json", action="store_true", help="以 JSON 格式输出检查结果")
    parser.add_argument("--force", action="store_true", help="忽略本地缓存，立即查询远端")
    parser.add_argument("--ttl", type=int, default=DEFAULT_TTL_SECONDS, help=f"缓存有效期（秒，默认 {DEFAULT_TTL_SECONDS}）")
    parser.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT_SECONDS,
                        help=f"远端查询超时（秒，默认 {DEFAULT_TIMEOUT_SECONDS}）")
    parser.add_argument("--remote", help="指定 Git remote 名称（默认优先 origin）")
    parser.add_argument("--remote-url", help="覆盖 Git ls-remote 查询地址")
    parser.add_argument("--version-url", default=DEFAULT_VERSION_URL,
                        help="非 Git 副本安装时的远端 VERSION URL")
    parser.add_argument("--cache-file", type=Path, help="覆盖缓存文件路径")
    parser.add_argument("--skill-root", type=Path, default=SKILL_ROOT, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)

    try:
        result = check_for_updates(
            skill_root=args.skill_root.resolve(),
            project=args.project,
            remote=args.remote,
            remote_url=args.remote_url,
            version_url=args.version_url,
            cache_file=args.cache_file,
            ttl=max(0, args.ttl),
            timeout=max(0.2, args.timeout),
            force=args.force,
        )
    except ValueError as error:
        print(f"版本检查失败：{error}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        output = format_report(result, quiet=args.quiet, project=args.project)
        if output:
            print(output)
    return 0


if __name__ == "__main__":
    sys.exit(main())
