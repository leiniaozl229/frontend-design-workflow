#!/usr/bin/env python3
"""Generate the demo-kit task list from the 任务清单 table in a plan.md."""

from __future__ import annotations

import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import re
import sys

sys.dont_write_bytecode = True

FIELD_MAP = {
    "任务编号": "id",
    "需求与现状": "requirement",
    "交付结果": "deliverable",
    "前置依赖": "dependency",
    "验收场景": "acceptance",
    "状态": "status",
    "Brief": "brief",
    "最近一次运行": "latest_run",
    "验收报告": "report",
    "演示方式": "demo",
}
TASK_SECTION = "任务清单"


# 只去掉常见的行内排版标签；`<Select>`、a<5 这类正文内容保持原样。
INLINE_TAGS = re.compile(r"</?(?:b|i|u|s|em|strong|span|sup|sub|small|mark|del|ins|font|code|kbd)(?:\s[^<>]*)?>", re.I)


def clean_cell(value: str) -> str:
    codes: list[str] = []

    def keep(match: re.Match) -> str:
        codes.append(match.group(1))
        return f"\x00{len(codes) - 1}\x00"

    text = re.sub(r"`([^`]*)`", keep, value)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<((?:https?|mailto):[^<>\s]+)>", r"\1", text)
    text = INLINE_TAGS.sub("", text)
    text = text.replace("\\|", "|").replace("**", "")
    text = re.sub(r"\x00(\d+)\x00", lambda match: codes[int(match.group(1))].replace("\\|", "|"), text)
    return "\n".join(" ".join(line.split()) for line in text.splitlines()).strip()


def split_row(line: str) -> list[str]:
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|") and not body.endswith("\\|"):
        body = body[:-1]
    cells, current, in_code = [], "", False
    i = 0
    while i < len(body):
        char = body[i]
        if char == "\\" and i + 1 < len(body) and body[i + 1] == "|":
            current += "\\|"
            i += 2
            continue
        if char == "`":
            in_code = not in_code
        if char == "|" and not in_code:
            cells.append(current.strip())
            current = ""
        else:
            current += char
        i += 1
    cells.append(current.strip())
    return cells


def is_separator(cells: list[str]) -> bool:
    return bool(cells) and all(re.fullmatch(r":?-+:?", cell.replace(" ", "")) for cell in cells)


def find_tables(text: str) -> list[list[tuple[int, list[str]]]]:
    tables, current, fence = [], [], None
    for number, line in enumerate(text.splitlines(), start=1):
        marker = re.match(r"\s*(`{3,}|~{3,})", line)
        if marker:
            if fence is None:
                fence = marker.group(1)[0]
            elif marker.group(1)[0] == fence:
                fence = None
        if fence is None and not marker and line.lstrip().startswith("|"):
            current.append((number, split_row(line)))
        elif current:
            tables.append(current)
            current = []
    if current:
        tables.append(current)
    return [table for table in tables if len(table) >= 2 and is_separator(table[1][1])]


def task_section(text: str) -> str:
    match = re.search(rf"(?m)^##\s+{TASK_SECTION}\s*$", text)
    if not match:
        return text
    rest = text[match.end():]
    end = re.search(r"(?m)^##\s+", rest)
    return rest[: end.start()] if end else rest


def parse_plan(text: str) -> list[dict]:
    # 注释替换为同样行数的空行，保持报错中的行号与原文件一致。
    text = re.sub(r"<!--.*?-->", lambda match: "\n" * match.group(0).count("\n"), text, flags=re.S)
    candidates = find_tables(task_section(text)) or find_tables(text)
    table = next((t for t in candidates if "任务编号" in [clean_cell(c) for c in t[0][1]]), None)
    if table is None:
        raise ValueError("未找到包含「任务编号」列的任务清单表格。")
    headers = [clean_cell(cell) for cell in table[0][1]]
    tasks = []
    for number, row in table[2:]:
        if len(row) > len(headers):
            raise ValueError(f"第 {number} 行有 {len(row)} 列，多于表头的 {len(headers)} 列；"
                             "单元格内的竖线需写成 \\|。")
        values = [clean_cell(cell) for cell in row] + [""] * (len(headers) - len(row))
        task: dict = {}
        extra: dict = {}
        for header, value in zip(headers, values):
            if not header or not value:
                continue
            key = FIELD_MAP.get(header)
            if key:
                task[key] = value
            else:
                extra[header] = value
        if not task.get("id"):
            continue
        if extra:
            task["extra"] = extra
        tasks.append(task)
    if not tasks:
        raise ValueError("任务清单表格中没有填写任务编号的行。")
    ids = [task["id"] for task in tasks]
    duplicates = sorted({item for item in ids if ids.count(item) > 1})
    if duplicates:
        raise ValueError(f"任务编号重复：{', '.join(duplicates)}")
    return tasks


def plan_title(text: str, plan_path: Path) -> str:
    match = re.search(r"(?m)^#\s+(.+?)\s*$", text)
    heading = clean_cell(match.group(1)) if match else "需求清单"
    topic = plan_path.parent.name
    return f"{heading} · {topic}" if topic and topic not in heading else heading


def build_plan(plan_path: Path, source_label: str | None = None) -> dict:
    text = plan_path.read_text(encoding="utf-8")
    if source_label is None:
        try:
            source_label = os.path.relpath(plan_path, Path.cwd())
        except ValueError:
            source_label = ""
        if not source_label or source_label.startswith(".."):
            # 不把本机绝对路径带进要分发的 demo。
            source_label = f"{plan_path.parent.name}/{plan_path.name}"
    return {
        "title": plan_title(text, plan_path),
        "source": Path(source_label).as_posix(),
        "generated_at": datetime.now().astimezone().strftime("%Y-%m-%d %H:%M"),
        "tasks": parse_plan(text),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="从 plan.md 的任务清单生成 demo-kit 使用的需求数据。")
    parser.add_argument("--plan", required=True, help="plan.md 路径")
    parser.add_argument("--output", help="输出文件；省略时输出到标准输出")
    parser.add_argument("--format", choices=("json", "global"), default="json",
                        help="json：供打包工具 import；global：生成 window.DEMO_PLAN = ...，供 <script src> 直接加载")
    parser.add_argument("--source-label", help="面板中显示的来源路径，默认为相对当前目录的 plan.md 路径")
    args = parser.parse_args(argv)

    try:
        data = build_plan(Path(args.plan).resolve(), args.source_label)
    except (OSError, ValueError) as error:
        print(f"生成失败：{error}", file=sys.stderr)
        return 1
    body = json.dumps(data, ensure_ascii=False, indent=2)
    content = (f"window.DEMO_PLAN = {body};\n" if args.format == "global" else body + "\n")
    if args.output:
        output = Path(args.output)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(content, encoding="utf-8")
        print(f"已生成 {len(data['tasks'])} 个任务：{output}")
    else:
        sys.stdout.write(content)
    return 0


if __name__ == "__main__":
    sys.exit(main())
