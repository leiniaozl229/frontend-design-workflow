"""Save bounded, reviewable source snapshots without changing the Git workspace."""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import stat
import subprocess
import uuid


MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_TOTAL_BYTES = 100 * 1024 * 1024
MAX_CANDIDATES = 10000
GENERATED_PARTS = {".git", "node_modules", "__pycache__", "dist", "build", ".next", ".nuxt", "coverage"}
CREDENTIAL_PARTS = {".auth", ".ssh", ".aws", ".azure", ".gnupg"}
CREDENTIAL_NAMES = {".netrc", ".npmrc", ".pypirc", ".git-credentials", "credentials.json", "credentials"}
PRIVATE_KEY_SUFFIXES = {".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"}


class SnapshotError(ValueError):
    """The snapshot is incomplete or its destination is unsafe."""


def _relative_git_path(raw: bytes) -> Path:
    name = os.fsdecode(raw)
    parsed = PurePosixPath(name)
    if not name or parsed.is_absolute() or ".." in parsed.parts:
        raise SnapshotError("Git 返回了无效的项目相对路径。")
    path = Path(*parsed.parts)
    if path.is_absolute():
        raise SnapshotError("Git 路径不能是绝对路径。")
    return path


def _exclusion(path: Path, destination_relative: Path | None) -> str | None:
    parts = path.parts
    lowered = tuple(part.lower() for part in parts)
    name = path.name.lower()
    if destination_relative is not None and (path == destination_relative or destination_relative in path.parents):
        return "snapshot_destination"
    if len(parts) >= 2 and parts[0] == ".design-flow" and parts[1] in {"runs", "iterations", "run.lock"}:
        return "workflow_run_output"
    if any(part in GENERATED_PARTS for part in parts) or path.suffix.lower() == ".pyc":
        return "generated_or_cache"
    if (any(part in CREDENTIAL_PARTS for part in lowered)
            or name in {".env", ".envrc"} or name.startswith(".env.")
            or name in CREDENTIAL_NAMES
            or path.suffix.lower() in PRIVATE_KEY_SUFFIXES
            or name.startswith(("id_rsa", "id_ed25519", "id_ecdsa", "id_dsa"))
            or (".codex" in lowered and name in {"auth.json", "auth.json.bak"})):
        return "credential_or_private_key_filename"
    return None


def _copy_regular(source: Path, target: Path, before: os.stat_result, remaining: int, max_total_bytes: int) -> dict:
    if before.st_size > MAX_FILE_BYTES:
        raise SnapshotError(f"单文件超过 {MAX_FILE_BYTES} 字节快照上限：{source.name}")
    if before.st_size > remaining:
        raise SnapshotError(f"源文件总量超过 {max_total_bytes} 字节快照上限。")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    descriptor = os.open(source, flags)
    digest = hashlib.sha256()
    copied = 0
    try:
        opened = os.fstat(descriptor)
        if (not stat.S_ISREG(opened.st_mode)
                or (opened.st_dev, opened.st_ino) != (before.st_dev, before.st_ino)):
            raise SnapshotError(f"源文件在快照前发生变化：{source.name}")
        target.parent.mkdir(parents=True, exist_ok=True)
        with os.fdopen(descriptor, "rb", closefd=False) as reader, target.open("xb") as writer:
            while chunk := reader.read(1024 * 1024):
                copied += len(chunk)
                if copied > MAX_FILE_BYTES or copied > remaining:
                    raise SnapshotError(f"复制过程中源文件超过快照大小上限：{source.name}")
                digest.update(chunk)
                writer.write(chunk)
        after = os.fstat(descriptor)
        current = source.lstat()
        signature = lambda value: (value.st_dev, value.st_ino, value.st_size, value.st_mtime_ns, value.st_ctime_ns)
        if signature(opened) != signature(after) or signature(after) != signature(current):
            raise SnapshotError(f"源文件在快照期间发生变化：{source.name}")
        mode = stat.S_IMODE(opened.st_mode)
        os.chmod(target, mode & 0o777)
        return {"kind": "file", "sha256": digest.hexdigest(), "bytes": copied,
                "mode": mode, "mtime_ns": opened.st_mtime_ns}
    finally:
        os.close(descriptor)


def snapshot_project(project: Path, destination: Path, *, output_root: Path | None = None,
                     max_total_bytes: int = MAX_TOTAL_BYTES) -> dict:
    """Copy Git-listed source into an empty directory under the output root.

    Symlinks are recorded as metadata and never recreated. Ignored files and
    named credential/generated paths are outside this snapshot's scope.
    A missing manifest means a failed/incomplete snapshot; partial copies remain
    available for diagnosis. No source files or Git index entries are changed.
    """
    project = Path(project).resolve()
    if not project.is_dir():
        raise SnapshotError("快照项目目录不存在。")
    output_root = project if output_root is None else Path(output_root).resolve()
    if not output_root.is_dir() or max_total_bytes <= 0:
        raise SnapshotError("快照根目录须存在，且快照大小上限须大于 0。")
    destination = Path(destination)
    if not destination.is_absolute():
        destination = output_root / destination
    if destination.is_symlink():
        raise SnapshotError("快照目标目录不能是软链接。")
    destination = destination.resolve()
    if destination == output_root or not destination.is_relative_to(output_root):
        raise SnapshotError("快照目标必须是产物根目录内的独立目录。")
    if destination.exists() and (not destination.is_dir() or any(destination.iterdir())):
        raise SnapshotError("快照目标必须为空；已有快照不会被覆盖。")
    source_relative = destination.relative_to(project) if destination.is_relative_to(project) else None

    try:
        listed = subprocess.run(
            ["git", "-C", str(project), "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
            capture_output=True, timeout=30, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise SnapshotError("无法在 30 秒内枚举 Git 源文件，请检查 Git 与项目目录。") from error
    if listed.returncode:
        raise SnapshotError("Git 源文件枚举失败，请确认项目是可访问的 Git 仓库。")
    raw_paths = sorted(set(part for part in listed.stdout.split(b"\0") if part))
    if len(raw_paths) > MAX_CANDIDATES:
        raise SnapshotError(f"Git 候选文件超过 {MAX_CANDIDATES} 项快照上限。")

    destination.mkdir(parents=True, exist_ok=True)
    marker = destination / ".snapshot-in-progress"
    try:
        marker_descriptor = os.open(marker, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError as error:
        raise SnapshotError("此目标目录已有正在写入的快照。") from error
    os.close(marker_descriptor)
    temporary_manifest = destination / (".manifest-" + uuid.uuid4().hex + ".tmp")
    entries = []
    excluded = Counter()
    total_bytes = 0
    file_count = 0
    try:
        # Recheck after acquiring the destination marker to avoid overwriting
        # another snapshot that won the race between the initial check and mkdir.
        if any(path != marker for path in destination.iterdir()):
            raise SnapshotError("快照目标已被其他操作写入；未覆盖已有内容。")
        for raw in raw_paths:
            relative = _relative_git_path(raw)
            reason = _exclusion(relative, source_relative)
            if reason:
                excluded[reason] += 1
                continue
            source = project / relative
            if not source.parent.resolve().is_relative_to(project):
                raise SnapshotError(f"源文件的父路径越出项目目录：{relative.as_posix()}")
            try:
                metadata = source.lstat()
            except FileNotFoundError:
                entries.append({"path": relative.as_posix(), "kind": "missing"})
                continue
            if stat.S_ISLNK(metadata.st_mode):
                entries.append({"path": relative.as_posix(), "kind": "symlink", "target": os.readlink(source),
                                "mode": stat.S_IMODE(metadata.st_mode)})
            elif stat.S_ISREG(metadata.st_mode):
                if not source.resolve().is_relative_to(project):
                    raise SnapshotError(f"源文件越出项目目录：{relative.as_posix()}")
                saved = _copy_regular(source, destination / "files" / relative, metadata,
                                      max_total_bytes - total_bytes, max_total_bytes)
                total_bytes += saved["bytes"]
                file_count += 1
                entries.append({"path": relative.as_posix(), **saved})
            elif stat.S_ISDIR(metadata.st_mode):
                # Git gitlinks/submodules are not expanded by this helper.
                entries.append({"path": relative.as_posix(), "kind": "directory_not_expanded"})
            else:
                raise SnapshotError(f"快照不支持此文件类型：{relative.as_posix()}")
        manifest = {
            "version": 1,
            "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "files": file_count, "total_bytes": total_bytes, "entries": entries,
            "excluded": {"count": sum(excluded.values()), "by_reason": dict(sorted(excluded.items()))},
            "scope": "Git 已跟踪及未忽略的新文件；忽略文件不枚举，凭据命名文件与生成目录被排除。",
            "restore_note": "仅用于审查和手工恢复源文件；不包含完整环境或凭据，软链接仅记录目标，子模块不展开。",
        }
        temporary_manifest.write_text(json.dumps(manifest, ensure_ascii=True, indent=2) + "\n", encoding="utf-8")
        temporary_manifest.replace(destination / "manifest.json")
        return {"manifest": (destination / "manifest.json").relative_to(output_root).as_posix(), "files": file_count,
                "total_bytes": total_bytes, "entries": len(entries), "excluded": sum(excluded.values())}
    except OSError as error:
        raise SnapshotError(f"源文件快照未完成：{error.strerror or type(error).__name__}") from error
    finally:
        temporary_manifest.unlink(missing_ok=True)
        marker.unlink(missing_ok=True)
