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
}
TASK_SECTION = "任务清单"


def clean_cell(value: str) -> str:
    text = re.sub(r"<br\s*/?>", "\n", value, flags=re.I)
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("\\|", "|").replace("**", "").replace("`", "")
    return "\n".join(" ".join(line.split()) for line in text.splitlines()).strip()


def split_row(line: str) -> list[str]:
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|") and not body.endswith("\\|"):
        body = body[:-1]
    return [cell.strip() for cell in re.split(r"(?<!\\)\|", body)]


def is_separator(cells: list[str]) -> bool:
    return bool(cells) and all(re.fullmatch(r":?-{3,}:?", cell.replace(" ", "")) for cell in cells)


def find_tables(text: str) -> list[list[list[str]]]:
    tables, current = [], []
    for line in text.splitlines():
        if line.lstrip().startswith("|"):
            current.append(split_row(line))
        elif current:
            tables.append(current)
            current = []
    if current:
        tables.append(current)
    return [table for table in tables if len(table) >= 2 and is_separator(table[1])]


def task_section(text: str) -> str:
    match = re.search(rf"(?m)^##\s+{TASK_SECTION}\s*$", text)
    if not match:
        return text
    rest = text[match.end():]
    end = re.search(r"(?m)^##\s+", rest)
    return rest[: end.start()] if end else rest


def parse_plan(text: str) -> list[dict]:
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    candidates = find_tables(task_section(text)) or find_tables(text)
    table = next((t for t in candidates if "任务编号" in [clean_cell(c) for c in t[0]]), None)
    if table is None:
        raise ValueError("未找到包含「任务编号」列的任务清单表格。")
    headers = [clean_cell(cell) for cell in table[0]]
    tasks = []
    for row in table[2:]:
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
            source_label = str(plan_path)
        if source_label.startswith(".."):
            source_label = str(plan_path)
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
