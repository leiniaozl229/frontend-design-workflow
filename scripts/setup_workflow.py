#!/usr/bin/env python3
"""Package sync and project installer for frontend-design-workflow skill."""

from __future__ import annotations

import argparse
from pathlib import Path
import re
import shutil
import sys

try:
    import tomllib  # type: ignore[import-not-found]
except ModuleNotFoundError:
    tomllib = None

# Avoid creating __pycache__ inside the skill or template repository.
sys.dont_write_bytecode = True

SKILL_ROOT = Path(__file__).resolve().parents[1]

# Mapping of (repo-relative path, skill-relative path).
SYNC_PAIRS: tuple[tuple[str, str], ...] = (
    (".codex/config.toml", "assets/codex-agents/config.snippet.toml"),
    (".codex/agents/design_architect.toml", "assets/codex-agents/design_architect.toml"),
    (".codex/agents/frontend_builder.toml", "assets/codex-agents/frontend_builder.toml"),
    (".codex/agents/visual_reviewer.toml", "assets/codex-agents/visual_reviewer.toml"),
    (".codex/agents/qa_reviewer.toml", "assets/codex-agents/qa_reviewer.toml"),
    (".codex/agents/code_reviewer.toml", "assets/codex-agents/code_reviewer.toml"),
    (".design-flow/iterate.py", "assets/design-flow/iterate.py"),
    (".design-flow/run.py", "assets/design-flow/run.py"),
    (".design-flow/source_snapshot.py", "assets/design-flow/source_snapshot.py"),
    (".design-flow/iteration.md", "assets/design-flow/iteration.md"),
    (".design-flow/iteration.schema.json", "assets/design-flow/iteration.schema.json"),
    (".design-flow/orchestrator.md", "assets/design-flow/orchestrator.md"),
    (".design-flow/result.schema.json", "assets/design-flow/result.schema.json"),
    (".design-flow/plan.md", "assets/templates/plan.md"),
    (".design-flow/brief.md", "assets/templates/brief.md"),
    (".design-flow/references.example.json", "assets/templates/references.example.json"),
    (".design-flow/references.json", "assets/templates/references.json"),
    (".design-flow/browser-check.example.mjs", "assets/templates/browser-check.example.mjs"),
    ("DESIGN.md", "references/visual-principles.md"),
)

ROLE_META: dict[str, tuple[str, str]] = {
    "design_architect": ("UI/UX 设计架构师", "`design`、`iterate`（首轮）、`plan`（可选辅助）"),
    "frontend_builder": ("前端实现者", "`iterate`（唯一业务源码写入者）"),
    "visual_reviewer": ("视觉与响应式审查者", "`review(visual/all)`、`iterate`"),
    "qa_reviewer": ("构建、交互与可访问性审查者", "`review(qa/all)`、`iterate`"),
    "code_reviewer": ("前端静态代码与 Diff 审核者", "`review(code/all)`"),
}

AGENT_TOML_NAMES = tuple(f"{role}.toml" for role in ROLE_META)

FLOW_RUNTIME_FILES = (
    "iterate.py",
    "run.py",
    "source_snapshot.py",
    "iteration.md",
    "iteration.schema.json",
    "orchestrator.md",
    "result.schema.json",
)

TEMPLATE_INIT_FILES = (
    "plan.md",
    "brief.md",
    "references.example.json",
    "references.json",
    "browser-check.example.mjs",
)

PRESERVED_USER_INPUTS = {"plan.md", "brief.md", "references.json"}

REQUIRED_GITIGNORE_ENTRIES = (
    ".design-flow/runs/",
    ".design-flow/iterations/",
    ".design-flow/run.lock",
)


def parse_agent_toml(path: Path) -> dict[str, str]:
    """Parse a Codex agent TOML file using tomllib (3.11+) or an exact stdlib fallback."""
    raw = path.read_text(encoding="utf-8")
    if tomllib is not None:
        data = tomllib.loads(raw)
        return {k: str(v) for k, v in data.items() if isinstance(v, str)}

    result: dict[str, str] = {}
    for key in ("name", "description", "sandbox_mode"):
        match = re.search(rf'(?m)^{key}\s*=\s*"((?:[^"\\]|\\.)*)"\s*$', raw)
        if match:
            result[key] = bytes(match.group(1), "utf-8").decode("unicode_escape")

    multi = re.search(r"(?ms)^developer_instructions\s*=\s*'''\r?\n?(.*?)'''\s*$", raw)
    if not multi:
        raise ValueError(f"无法解析 {path} 中的 developer_instructions（需要 '''...''' 字面量）。")
    result["developer_instructions"] = multi.group(1)
    return result


def render_role_markdown(role: str, toml_path: Path) -> str:
    """Deterministically generate references/roles/<role>.md from .codex/agents/<role>.toml."""
    data = parse_agent_toml(toml_path)
    title, scenarios = ROLE_META[role]
    sandbox = data.get("sandbox_mode")
    sandbox_line = f"- **沙箱模式**：`{sandbox}`\n" if sandbox else ""
    instructions = data["developer_instructions"].strip()
    return (
        f"<!-- AUTO-GENERATED from .codex/agents/{role}.toml by setup_workflow.py; do not edit manually. -->\n\n"
        f"# 角色规程：{role}（{title}）\n\n"
        f"- **角色定位**：{data['description']}\n"
        f"- **适用场景**：{scenarios}\n"
        f"{sandbox_line}"
        f"- **对应自定义代理**：`.codex/agents/{role}.toml`\n\n"
        f"## 执行指令（与 `.codex/agents/{role}.toml` 保持单一事实源同步）\n\n"
        f"{instructions}\n"
    )


def _copy_file(src: Path, dst: Path, *, overwrite: bool, dry_run: bool, label: str) -> str:
    if not src.is_file():
        raise FileNotFoundError(f"缺少源文件：{src}")
    existed = dst.exists()
    if existed and not overwrite:
        print(f"[保留] {label}：{dst}（已存在，未覆盖）")
        return "skipped"
    action = "覆盖" if existed else "写入"
    if dry_run:
        print(f"[预览-{action}] {label}：{dst}")
        return "planned"
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
    print(f"[{action}] {label}：{dst}")
    return "written"


def _write_text(dst: Path, content: str, *, dry_run: bool, label: str) -> str:
    existed = dst.exists()
    action = "覆盖" if existed else "写入"
    if dry_run:
        print(f"[预览-{action}] {label}：{dst}")
        return "planned"
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(content, encoding="utf-8")
    print(f"[{action}] {label}：{dst}")
    return "written"


def _merge_config_toml(config_src: Path, config_dst: Path, *, merge_config: bool, dry_run: bool) -> None:
    if not config_dst.exists():
        _copy_file(config_src, config_dst, overwrite=False, dry_run=dry_run, label="配置")
        return

    existing = config_dst.read_text(encoding="utf-8")
    if re.search(r"(?m)^\s*\[agents\]\s*(?:#.*)?$", existing):
        print(f"[保留] 配置：{config_dst}（已包含 [agents] 配置段，未修改）")
        return

    if not merge_config:
        print(f"[保留] 配置：{config_dst}（已存在且缺少 [agents]；可加 --merge-config 安全追加，或手动合并）")
        return

    snippet = config_src.read_text(encoding="utf-8").strip()
    sep = "\n\n" if existing.strip() else ""
    merged = existing.rstrip() + sep + snippet + "\n"
    if dry_run:
        print(f"[预览-追加] 配置：{config_dst}（将追加 [agents] 配置段）")
        return
    config_dst.write_text(merged, encoding="utf-8")
    print(f"[追加] 配置：{config_dst}（已安全追加 [agents] 配置段）")


def _update_gitignore(target: Path, *, update_gitignore: bool, dry_run: bool) -> None:
    gitignore = target / ".gitignore"
    existing_text = gitignore.read_text(encoding="utf-8") if gitignore.is_file() else ""
    existing_lines = {line.strip() for line in existing_text.splitlines() if line.strip()}
    missing = [entry for entry in REQUIRED_GITIGNORE_ENTRIES if entry not in existing_lines]

    if not missing:
        print(f"[一致] .gitignore：已包含工作流运行产物忽略规则。")
        return

    if not update_gitignore:
        print(f"[提示] .gitignore 缺少忽略项：{', '.join(missing)}（可加 --update-gitignore 自动追加）")
        return

    block = "# 工作流运行记录与临时锁（由 frontend-design-workflow 追加）\n" + "\n".join(missing) + "\n"
    sep = "\n\n" if existing_text.strip() else ""
    updated = existing_text.rstrip() + sep + block if existing_text.strip() else block
    if dry_run:
        print(f"[预览-追加] .gitignore：{gitignore}（将追加 {', '.join(missing)}）")
        return
    gitignore.write_text(updated, encoding="utf-8")
    print(f"[追加] .gitignore：{gitignore}（已追加 {', '.join(missing)}）")


def install_agents(codex_base: Path, *, force: bool, dry_run: bool, merge_config: bool) -> None:
    agents_src_dir = SKILL_ROOT / "assets" / "codex-agents"
    agents_dst_dir = codex_base / "agents"
    for filename in AGENT_TOML_NAMES:
        _copy_file(
            agents_src_dir / filename,
            agents_dst_dir / filename,
            overwrite=force,
            dry_run=dry_run,
            label="子智能体",
        )
    _merge_config_toml(
        agents_src_dir / "config.snippet.toml",
        codex_base / "config.toml",
        merge_config=merge_config,
        dry_run=dry_run,
    )


def install_full(
    target: Path,
    *,
    force: bool,
    dry_run: bool,
    merge_config: bool,
    update_gitignore: bool,
) -> None:
    install_agents(target / ".codex", force=force, dry_run=dry_run, merge_config=merge_config)

    flow_src_dir = SKILL_ROOT / "assets" / "design-flow"
    flow_dst_dir = target / ".design-flow"
    for filename in FLOW_RUNTIME_FILES:
        _copy_file(
            flow_src_dir / filename,
            flow_dst_dir / filename,
            overwrite=force,
            dry_run=dry_run,
            label="工作流核心",
        )

    tpl_src_dir = SKILL_ROOT / "assets" / "templates"
    for filename in TEMPLATE_INIT_FILES:
        allow_overwrite = force and filename not in PRESERVED_USER_INPUTS
        _copy_file(
            tpl_src_dir / filename,
            flow_dst_dir / filename,
            overwrite=allow_overwrite,
            dry_run=dry_run,
            label="输入模板",
        )

    _copy_file(
        SKILL_ROOT / "references" / "visual-principles.md",
        target / "DESIGN.md",
        overwrite=False,
        dry_run=dry_run,
        label="视觉规范",
    )

    _update_gitignore(target, update_gitignore=update_gitignore, dry_run=dry_run)


def sync_from_repo(repo_root: Path, *, dry_run: bool) -> int:
    missing = [repo_rel for repo_rel, _ in SYNC_PAIRS if not (repo_root / repo_rel).is_file()]
    if missing:
        for item in missing:
            print(f"[错误] 仓库缺少待同步文件：{repo_root / item}", file=sys.stderr)
        return 1
    for repo_rel, skill_rel in SYNC_PAIRS:
        src = repo_root / repo_rel
        dst = SKILL_ROOT / skill_rel
        if dst.is_file() and src.read_bytes() == dst.read_bytes():
            print(f"[一致] {skill_rel}")
            continue
        _copy_file(src, dst, overwrite=True, dry_run=dry_run, label="同步")

    for role in ROLE_META:
        toml_path = repo_root / ".codex" / "agents" / f"{role}.toml"
        rendered = render_role_markdown(role, toml_path)
        role_md = SKILL_ROOT / "references" / "roles" / f"{role}.md"
        if role_md.is_file() and role_md.read_text(encoding="utf-8") == rendered:
            print(f"[一致] references/roles/{role}.md")
            continue
        _write_text(role_md, rendered, dry_run=dry_run, label="生成角色规程")
    return 0


def check_sync(repo_root: Path) -> int:
    mismatches: list[str] = []
    for repo_rel, skill_rel in SYNC_PAIRS:
        src = repo_root / repo_rel
        dst = SKILL_ROOT / skill_rel
        if not src.is_file():
            mismatches.append(f"仓库缺失：{repo_rel}")
            continue
        if not dst.is_file():
            mismatches.append(f"Skill 资产缺失：{skill_rel}")
            continue
        if src.read_bytes() != dst.read_bytes():
            mismatches.append(f"内容不一致：{repo_rel} != {skill_rel}")

    for role in ROLE_META:
        toml_path = repo_root / ".codex" / "agents" / f"{role}.toml"
        role_md = SKILL_ROOT / "references" / "roles" / f"{role}.md"
        if not toml_path.is_file():
            mismatches.append(f"仓库缺失角色定义：.codex/agents/{role}.toml")
            continue
        if not role_md.is_file():
            mismatches.append(f"Skill 缺失角色规程：references/roles/{role}.md")
            continue
        expected = render_role_markdown(role, toml_path)
        if role_md.read_text(encoding="utf-8") != expected:
            mismatches.append(f"角色规程与 TOML 不同步：references/roles/{role}.md != .codex/agents/{role}.toml")

    if mismatches:
        for msg in mismatches:
            print(f"[不同步] {msg}", file=sys.stderr)
        return 1
    total = len(SYNC_PAIRS) + len(ROLE_META)
    print(f"全部 {total} 项资产与角色规程与仓库完全同步。")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="安装或同步 frontend-design-workflow Skill 资产。")
    parser.add_argument("--mode", choices=("agents", "full"), help="安装模式：agents（仅角色配置）或 full（完整工作流）")
    parser.add_argument("--scope", choices=("project", "global"), default="project",
                        help="agents 安装范围：project（<target>/.codex）或 global（~/.codex 或指定 --target）")
    parser.add_argument("--target", help="目标项目根目录（global 模式下可用于覆盖默认 ~/.codex 目录）")
    parser.add_argument("--force", action="store_true",
                        help="覆盖已有的代理和工作流脚本（始终保留 brief.md/references.json/plan.md/DESIGN.md/config.toml）")
    parser.add_argument("--merge-config", action="store_true",
                        help="已有 config.toml 且不含 [agents] 时安全追加 [agents] 配置段")
    parser.add_argument("--update-gitignore", action="store_true",
                        help="在 full 模式下幂等追加 .design-flow 运行产物到目标 .gitignore")
    parser.add_argument("--dry-run", action="store_true", help="仅预览将要写入或保留的文件，不实际修改")
    parser.add_argument("--sync-from-repo", metavar="REPO_ROOT", help="从模板仓库根目录同步更新 Skill 内置资产与角色规程")
    parser.add_argument("--check-sync", metavar="REPO_ROOT", help="校验 Skill 内置资产与角色规程是否与模板仓库一致")
    args = parser.parse_args(argv)

    actions = sum(bool(x) for x in (args.mode, args.sync_from_repo, args.check_sync))
    if actions != 1:
        parser.error("请从 --mode、--sync-from-repo、--check-sync 中精确选择一项操作。")

    if args.sync_from_repo:
        return sync_from_repo(Path(args.sync_from_repo).resolve(), dry_run=args.dry_run)
    if args.check_sync:
        return check_sync(Path(args.check_sync).resolve())

    if args.mode == "agents":
        if args.scope == "global":
            codex_base = Path(args.target).resolve() if args.target else (Path.home() / ".codex")
        else:
            project_root = Path(args.target or ".").resolve()
            codex_base = project_root / ".codex"
        install_agents(codex_base, force=args.force, dry_run=args.dry_run, merge_config=args.merge_config)
        return 0

    if args.scope != "project":
        parser.error("--mode full 仅支持 --scope project。")
    target_root = Path(args.target or ".").resolve()
    install_full(
        target_root,
        force=args.force,
        dry_run=args.dry_run,
        merge_config=args.merge_config,
        update_gitignore=args.update_gitignore,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
