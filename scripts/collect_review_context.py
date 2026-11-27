#!/usr/bin/env python3
"""Collect read-only Git diff and workspace context for frontend code review."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import sys

sys.dont_write_bytecode = True


def _run_git(project: Path, args: list[str]) -> tuple[int, str, str]:
    proc = subprocess.run(
        ["git", "-C", str(project), *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    return proc.returncode, proc.stdout.strip(), proc.stderr.strip()


def build_context(project: Path, *, base: str | None = None, paths: list[str] | None = None) -> str:
    code, top, err = _run_git(project, ["rev-parse", "--show-toplevel"])
    if code != 0:
        raise RuntimeError(f"目标目录不是可用的 Git 仓库：{project}（{err}）")

    _, head_short, _ = _run_git(project, ["rev-parse", "--short", "HEAD"])
    _, branch, _ = _run_git(project, ["rev-parse", "--abbrev-ref", "HEAD"])
    _, status_short, _ = _run_git(project, ["status", "-sb"])

    path_args = ["--", *paths] if paths else []

    def git_checked(args: list[str]) -> str:
        code, out, err = _run_git(project, args)
        if code != 0:
            raise RuntimeError(f"git {' '.join(args)} 执行失败：{err or f'退出码 {code}'}")
        return out

    if base:
        merge_base = git_checked(["merge-base", base, "HEAD"])
        # 与合并基点比较工作区，已提交和未提交的改动都会计入。
        diff_scope = f"相对 `{base}` 的分支改动（合并基点 `{merge_base[:12]}`，含已提交、暂存与未暂存改动）"
        diff_stat = git_checked(["diff", "--stat", merge_base, *path_args])
        name_status = git_checked(["diff", "--name-status", merge_base, *path_args])
    elif head_short:
        diff_scope = "工作区未提交改动（含暂存与未暂存）"
        diff_stat = git_checked(["diff", "--stat", "HEAD", *path_args])
        name_status = git_checked(["diff", "--name-status", "HEAD", *path_args])
    else:
        diff_scope = "尚无提交，列出暂存区相对空树的改动"
        diff_stat = git_checked(["diff", "--cached", "--stat", *path_args])
        name_status = git_checked(["diff", "--cached", "--name-status", *path_args])

    untracked = git_checked(["ls-files", "--others", "--exclude-standard", *path_args])

    lines = [
        "# 代码审核上下文快照（只读）",
        "",
        f"- **采集时间（UTC）**：{datetime.now(timezone.utc).isoformat(timespec='seconds')}",
        f"- **Git 仓库根目录**：`{top}`",
        f"- **当前分支 / HEAD**：`{branch or 'unknown'}` / `{head_short or 'no-commits'}`",
        f"- **审核范围**：{diff_scope}",
    ]
    if paths:
        lines.append(f"- **限定路径**：{', '.join(f'`{p}`' for p in paths)}")

    lines.extend([
        "",
        "## 工作区状态（`git status -sb`）",
        "",
        "```text",
        status_short or "(clean)",
        "```",
        "",
        "## 变更文件清单（`--name-status`）",
        "",
        "```text",
        name_status or "(无已跟踪变更)",
        "```",
        "",
        "## 变更统计（`--stat`）",
        "",
        "```text",
        diff_stat or "(无差异统计)",
        "```",
    ])

    lines.extend([
        "",
        "## 未跟踪新文件",
        "",
        "```text",
        untracked or "(无)",
        "```",
    ])

    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="只读采集前端代码审核所需的 Git 版本与 diff 上下文。")
    parser.add_argument("--project", default=".", help="业务 Git 仓库根目录（默认当前目录）")
    parser.add_argument("--base", help="可选基准分支或提交（如 main），用于生成 <base>...HEAD 差异")
    parser.add_argument("--paths", nargs="*", help="可选限定的相对路径列表")
    parser.add_argument("--output", help="可选输出 Markdown 文件路径；省略时输出到标准输出")
    args = parser.parse_args(argv)

    try:
        content = build_context(Path(args.project).resolve(), base=args.base, paths=args.paths)
        if args.output:
            out_path = Path(args.output)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(content, encoding="utf-8")
            print(f"已写入审核上下文：{out_path}")
        else:
            sys.stdout.write(content)
        return 0
    except Exception as error:
        print(f"采集失败：{error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
