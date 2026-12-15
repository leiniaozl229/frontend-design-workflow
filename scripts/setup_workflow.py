#!/usr/bin/env python3
"""Project installer for the frontend-design-workflow skill across agent harnesses."""

from __future__ import annotations

import argparse
from datetime import datetime
import json
from pathlib import Path
import re
import shutil
import sys

try:
    import tomllib  # type: ignore[import-not-found]
except ModuleNotFoundError:
    tomllib = None

# Avoid creating __pycache__ inside the skill directory.
sys.dont_write_bytecode = True

SKILL_ROOT = Path(__file__).resolve().parents[1]
ROLES_DIR = SKILL_ROOT / "references" / "roles"
CODEX_CONFIG_SNIPPET = SKILL_ROOT / "assets" / "codex" / "config.snippet.toml"
VERSION_FILE = SKILL_ROOT / "VERSION"
STAMP_FILE = "version.json"

ROLE_NAMES = ("design_architect", "frontend_builder", "visual_reviewer", "qa_reviewer", "code_reviewer")

# harness -> (agents directory relative to project root, agents directory relative to home, file suffix)
HARNESSES: dict[str, tuple[str, str, str]] = {
    "codex": (".codex/agents", ".codex/agents", ".toml"),
    "opencode": (".opencode/agents", ".config/opencode/agents", ".md"),
    "antigravity": (".agents/agents", ".gemini/config/agents", ".md"),
}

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


def load_role(path: Path) -> dict:
    """Read a neutral role file: flat YAML frontmatter (name, description, read_only) plus Markdown instructions."""
    text = path.read_text(encoding="utf-8")
    match = re.match(r"---\n(.*?)\n---\n(.*)\Z", text, re.S)
    if not match:
        raise ValueError(f"角色文件缺少 YAML frontmatter：{path}")
    meta: dict[str, str] = {}
    for line in match.group(1).splitlines():
        key, sep, value = line.partition(":")
        if not sep or not key.strip():
            raise ValueError(f"角色文件 frontmatter 只支持 key: value 单行字段：{path}")
        meta[key.strip()] = value.strip()
    missing = {"name", "description", "read_only"} - set(meta)
    if missing:
        raise ValueError(f"角色文件缺少字段 {', '.join(sorted(missing))}：{path}")
    if meta["name"] != path.stem:
        raise ValueError(f"角色 name 必须与文件名一致：{path}")
    if meta["read_only"] not in ("true", "false"):
        raise ValueError(f"角色 read_only 只能为 true 或 false：{path}")
    instructions = match.group(2).strip()
    if not meta["description"] or not instructions:
        raise ValueError(f"角色 description 与执行指令不能为空：{path}")
    return {
        "name": meta["name"],
        "description": meta["description"],
        "read_only": meta["read_only"] == "true",
        "instructions": instructions,
    }


def load_roles() -> list[dict]:
    return [load_role(ROLES_DIR / f"{name}.md") for name in ROLE_NAMES]


def load_skill_version() -> str:
    """VERSION 是本 Skill 版本号的唯一来源，装配时写入版本戳。"""
    try:
        version = VERSION_FILE.read_text(encoding="utf-8").strip()
    except OSError as error:
        raise ValueError(f"无法读取版本文件：{VERSION_FILE}（{error}）") from error
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError(f"VERSION 必须是单行 x.y.z 版本号：{VERSION_FILE}")
    return version


def _quoted(value: str) -> str:
    # JSON strings are valid TOML basic strings and YAML double-quoted scalars.
    return json.dumps(value, ensure_ascii=False)


def render_codex(role: dict) -> str:
    if "'''" in role["instructions"]:
        raise ValueError(f"角色 {role['name']} 的执行指令不能包含 '''。")
    sandbox = 'sandbox_mode = "read-only"\n' if role["read_only"] else ""
    return (
        f"name = {_quoted(role['name'])}\n"
        f"description = {_quoted(role['description'])}\n"
        f"{sandbox}"
        f"developer_instructions = '''\n{role['instructions']}\n'''\n"
    )


def render_opencode(role: dict) -> str:
    lines = ["---", f"description: {_quoted(role['description'])}", "mode: subagent"]
    if role["read_only"]:
        lines += ["permissions:", "  - action: edit", '    resource: "*"', "    effect: deny"]
    return "\n".join(lines) + "\n---\n\n" + role["instructions"] + "\n"


def render_antigravity(role: dict) -> str:
    lines = [
        "---",
        f"name: {role['name']}",
        f"description: {_quoted(role['description'])}",
        "subagent: true",
        "mainAgent: false",
    ]
    return "\n".join(lines) + "\n---\n\n" + role["instructions"] + "\n"


RENDERERS = {"codex": render_codex, "opencode": render_opencode, "antigravity": render_antigravity}


def agents_dir(harness: str, *, scope: str, target: Path) -> Path:
    project_rel, home_rel, _ = HARNESSES[harness]
    return Path.home() / home_rel if scope == "global" else target / project_rel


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


def _write_text(dst: Path, content: str, *, overwrite: bool, dry_run: bool, label: str) -> str:
    existed = dst.exists()
    if existed and not overwrite:
        print(f"[保留] {label}：{dst}（已存在，未覆盖）")
        return "skipped"
    action = "覆盖" if existed else "写入"
    if dry_run:
        print(f"[预览-{action}] {label}：{dst}")
        return "planned"
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(content, encoding="utf-8")
    print(f"[{action}] {label}：{dst}")
    return "written"


def _read_stamp(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _stamp_payload(version: str, harnesses: list[str]) -> str:
    payload = {
        "skill": "frontend-design-workflow",
        "version": version,
        "installed_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "skill_path": str(SKILL_ROOT),
        "harnesses": harnesses,
    }
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


def _update_version_stamp(flow_dst_dir: Path, version: str, harnesses: list[str], *, force: bool,
                          dry_run: bool) -> None:
    """记录装配版本，便于事后确认某个 .design-flow/ 由哪一版 Skill 装配。"""
    path = flow_dst_dir / STAMP_FILE
    existing = _read_stamp(path)
    if existing is not None and not force:
        installed = existing.get("version") or "未知"
        if installed == version:
            print(f"[一致] 版本戳：{path}（{installed}）")
        else:
            print(f"[保留] 版本戳：{path}（已装配 {installed}，当前 {version}；加 --force 升级）")
        return
    _write_text(path, _stamp_payload(version, harnesses), overwrite=True, dry_run=dry_run,
                label=f"版本戳（{version}）")


def _has_agents_key(text: str) -> bool:
    """True when the TOML already defines a top-level agents table in any syntax."""
    if tomllib is not None:
        try:
            return "agents" in tomllib.loads(text)
        except tomllib.TOMLDecodeError:
            pass
    patterns = (
        r"(?m)^\s*\[\s*[\"']?agents[\"']?\s*[\].]",   # [agents] / [agents.x] / ["agents"]
        r"(?m)^\s*[\"']?agents[\"']?\s*[.=]",           # agents.enabled = / agents = {...}
    )
    return any(re.search(pattern, text) for pattern in patterns)


def _merge_config_toml(config_src: Path, config_dst: Path, *, merge_config: bool, dry_run: bool) -> None:
    if not config_dst.exists():
        _copy_file(config_src, config_dst, overwrite=False, dry_run=dry_run, label="Codex 配置")
        return

    existing = config_dst.read_text(encoding="utf-8")
    if _has_agents_key(existing):
        print(f"[保留] Codex 配置：{config_dst}（已包含 agents 配置，未修改）")
        return

    if not merge_config:
        print(f"[保留] Codex 配置：{config_dst}（已存在且缺少 [agents]；可加 --merge-config 安全追加，或手动合并）")
        return

    snippet = config_src.read_text(encoding="utf-8").strip()
    sep = "\n\n" if existing.strip() else ""
    merged = existing.rstrip() + sep + snippet + "\n"
    if dry_run:
        print(f"[预览-追加] Codex 配置：{config_dst}（将追加 [agents] 配置段）")
        return
    config_dst.write_text(merged, encoding="utf-8")
    print(f"[追加] Codex 配置：{config_dst}（已安全追加 [agents] 配置段）")


def _update_gitignore(target: Path, *, update_gitignore: bool, dry_run: bool) -> None:
    gitignore = target / ".gitignore"
    existing_text = gitignore.read_text(encoding="utf-8") if gitignore.is_file() else ""
    existing_lines = {line.strip() for line in existing_text.splitlines() if line.strip()}
    missing = [entry for entry in REQUIRED_GITIGNORE_ENTRIES if entry not in existing_lines]

    if not missing:
        print("[一致] .gitignore：已包含工作流运行产物忽略规则。")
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


def install_agents(harnesses: list[str], *, scope: str, target: Path, force: bool, dry_run: bool,
                   merge_config: bool) -> None:
    roles = load_roles()
    for harness in harnesses:
        directory = agents_dir(harness, scope=scope, target=target)
        suffix = HARNESSES[harness][2]
        for role in roles:
            _write_text(
                directory / f"{role['name']}{suffix}",
                RENDERERS[harness](role),
                overwrite=force,
                dry_run=dry_run,
                label=f"{harness} 角色",
            )
        if harness == "codex":
            _merge_config_toml(CODEX_CONFIG_SNIPPET, directory.parent / "config.toml",
                               merge_config=merge_config, dry_run=dry_run)


def install_full(
    target: Path,
    harnesses: list[str],
    *,
    force: bool,
    dry_run: bool,
    merge_config: bool,
    update_gitignore: bool,
) -> None:
    version = load_skill_version()
    if harnesses:
        install_agents(harnesses, scope="project", target=target, force=force, dry_run=dry_run,
                       merge_config=merge_config)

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

    # Controller prompts point general-purpose subagents at these role specs.
    load_roles()
    for name in ROLE_NAMES:
        _copy_file(
            ROLES_DIR / f"{name}.md",
            flow_dst_dir / "roles" / f"{name}.md",
            overwrite=force,
            dry_run=dry_run,
            label="角色规程",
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

    _update_version_stamp(flow_dst_dir, version, sorted(harnesses), force=force, dry_run=dry_run)
    _update_gitignore(target, update_gitignore=update_gitignore, dry_run=dry_run)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="把 frontend-design-workflow 的角色与迭代控制器装配到项目中。")
    parser.add_argument("--mode", choices=("agents", "full"),
                        help="agents（仅安装原生角色）或 full（角色 + .design-flow 控制器、模板与 DESIGN.md）")
    parser.add_argument("--version", action="store_true",
                        help="打印本 Skill 版本（读取 VERSION 文件）后退出")
    parser.add_argument("--check-update", action="store_true",
                        help="检查 Skill 远端是否有新版本（可配合 --target 检查项目版本戳，--force 忽略 24h 缓存）")
    parser.add_argument("--harness", action="append", choices=(*HARNESSES, "all"), default=[],
                        help="生成哪个 harness 的原生子智能体文件，可重复传入；all 表示全部。full 模式可省略")
    parser.add_argument("--scope", choices=("project", "global"), default="project",
                        help="agents 安装范围：project（<target> 下）或 global（各 harness 的用户目录）")
    parser.add_argument("--target", help="目标项目根目录（默认当前目录；global 范围不使用）")
    parser.add_argument("--force", action="store_true",
                        help="覆盖已有的角色和工作流脚本（始终保留 brief.md/references.json/plan.md/DESIGN.md/config.toml）")
    parser.add_argument("--merge-config", action="store_true",
                        help="Codex：已有 config.toml 且不含 [agents] 时安全追加 [agents] 配置段")
    parser.add_argument("--update-gitignore", action="store_true",
                        help="在 full 模式下幂等追加 .design-flow 运行产物到目标 .gitignore")
    parser.add_argument("--dry-run", action="store_true", help="仅预览将要写入或保留的文件，不实际修改")
    args = parser.parse_args(argv)

    if args.version:
        try:
            print(f"frontend-design-workflow {load_skill_version()}")
        except ValueError as error:
            print(f"装配失败：{error}", file=sys.stderr)
            return 1
        return 0
    if args.check_update:
        script_dir = str(Path(__file__).resolve().parent)
        if script_dir not in sys.path:
            sys.path.insert(0, script_dir)
        import check_update  # type: ignore[import-not-found]

        check_args: list[str] = []
        if args.target:
            check_args.extend(["--project", args.target])
        if args.force:
            check_args.append("--force")
        return check_update.main(check_args)
    if not args.mode:
        parser.error("--mode 必填：agents 或 full（查看版本用 --version，检查更新用 --check-update）。")

    harnesses = list(HARNESSES) if "all" in args.harness else list(dict.fromkeys(args.harness))
    if args.mode == "agents" and not harnesses:
        parser.error("--mode agents 需要至少一个 --harness（codex、opencode、antigravity 或 all）。")
    if args.scope == "global" and (args.mode != "agents" or args.target):
        parser.error("--scope global 仅用于 --mode agents，且不接受 --target。")

    target = Path(args.target or ".").resolve()
    try:
        if args.mode == "agents":
            install_agents(harnesses, scope=args.scope, target=target, force=args.force,
                           dry_run=args.dry_run, merge_config=args.merge_config)
        else:
            install_full(target, harnesses, force=args.force, dry_run=args.dry_run,
                         merge_config=args.merge_config, update_gitignore=args.update_gitignore)
    except (OSError, ValueError) as error:
        print(f"装配失败：{error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
