"""Offline tests for the frontend-design-workflow skill package and installer."""

from __future__ import annotations

from datetime import datetime
import importlib.util
import json
import os
from pathlib import Path
import py_compile
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

try:
    import tomllib  # type: ignore[import-not-found]
except ModuleNotFoundError:
    tomllib = None

SKILL_ROOT = Path(__file__).resolve().parents[1]
SETUP_SCRIPT = SKILL_ROOT / "scripts" / "setup_workflow.py"
COLLECT_SCRIPT = SKILL_ROOT / "scripts" / "collect_review_context.py"
CHECK_UPDATE_SCRIPT = SKILL_ROOT / "scripts" / "check_update.py"
PLAN_TO_DEMO_SCRIPT = SKILL_ROOT / "scripts" / "plan_to_demo.py"
EXPECTED_ROLES = (
    "design_architect",
    "frontend_builder",
    "visual_reviewer",
    "qa_reviewer",
    "code_reviewer",
)
READ_ONLY_ROLES = ("design_architect", "code_reviewer")
LINK_PATTERN = re.compile(r"\[[^\]]+\]\(([^)]+)\)")
# UTF-8 Chinese text decoded as Latin-1 shows up as characters in this range.
MOJIBAKE = re.compile(r"[\u0080-\u00ff]")

spec = importlib.util.spec_from_file_location("setup_workflow_test_module", SETUP_SCRIPT)
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


def run_setup(*args: str, env: dict | None = None) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(SETUP_SCRIPT), *args], capture_output=True, text=True,
                          check=False, env=env)


def frontmatter(text: str) -> dict[str, str]:
    block = text.split("---\n", 2)[1]
    return {key.strip(): value.strip() for key, _, value in
            (line.partition(":") for line in block.splitlines() if not line.startswith(" "))}


class SkillPackageTests(unittest.TestCase):
    def test_skill_metadata_and_links(self) -> None:
        skill_md = SKILL_ROOT / "SKILL.md"
        content = skill_md.read_text(encoding="utf-8")
        self.assertTrue(content.startswith("---\n"))
        meta = content.split("---\n", 2)[1]
        self.assertIn("name: frontend-design-workflow", meta)
        self.assertIn("description:", meta)
        self.assertIn("不要触发", meta)

        yaml_text = (SKILL_ROOT / "agents" / "openai.yaml").read_text(encoding="utf-8")
        for key in ("display_name:", "short_description:", "default_prompt:", "allow_implicit_invocation:"):
            self.assertIn(key, yaml_text)
        self.assertIn("implement", yaml_text)

        for mode_file in ("mode-plan.md", "mode-design.md", "mode-review.md", "mode-implement.md", "mode-iterate.md"):
            self.assertIn(f"references/{mode_file}", content)
        impl_text = (SKILL_ROOT / "references" / "mode-implement.md").read_text(encoding="utf-8")
        for keyword in ("implement", "iterate.py", "implementations/", "frontend_builder", "源码停写"):
            self.assertIn(keyword, impl_text)

        for md_file in [skill_md, *sorted((SKILL_ROOT / "references").rglob("*.md"))]:
            text = md_file.read_text(encoding="utf-8")
            for raw_target in LINK_PATTERN.findall(text):
                target = raw_target.split("#", 1)[0].strip()
                if not target or target.startswith(("http://", "https://", "mailto:")):
                    continue
                resolved = (md_file.parent / target).resolve()
                self.assertTrue(resolved.is_relative_to(SKILL_ROOT), f"{md_file} 中的链接越出 Skill 目录：{raw_target}")
                self.assertTrue(resolved.exists(), f"{md_file} 中的链接目标缺失：{raw_target}")
                if resolved.is_file():
                    self.assertGreater(resolved.stat().st_size, 0, f"{md_file} 中的链接目标为空：{raw_target}")

    def test_role_files_are_neutral_and_readable(self) -> None:
        roles = setup.load_roles()
        self.assertEqual([role["name"] for role in roles], list(EXPECTED_ROLES))
        for role in roles:
            with self.subTest(role=role["name"]):
                self.assertEqual(role["read_only"], role["name"] in READ_ONLY_ROLES)
                for field in ("description", "instructions"):
                    self.assertIsNone(MOJIBAKE.search(role[field]), f"{role['name']}.{field} 含乱码")
                    self.assertRegex(role[field], r"[\u4e00-\u9fff]")
                self.assertNotIn("Codex", role["instructions"])

    def test_role_parser_rejects_malformed_files(self) -> None:
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            path = Path(tmp) / "qa_reviewer.md"
            for text in (
                "no frontmatter\n",
                "---\nname: qa_reviewer\ndescription: x\n---\n\nbody\n",
                "---\nname: other\ndescription: x\nread_only: false\n---\n\nbody\n",
                "---\nname: qa_reviewer\ndescription: x\nread_only: maybe\n---\n\nbody\n",
                "---\nname: qa_reviewer\ndescription: x\nread_only: false\n---\n\n",
            ):
                path.write_text(text, encoding="utf-8")
                with self.subTest(text=text), self.assertRaises(ValueError):
                    setup.load_role(path)

    def test_harness_renderers_preserve_role_content(self) -> None:
        for role in setup.load_roles():
            with self.subTest(role=role["name"]):
                codex = setup.render_codex(role)
                if tomllib is not None:
                    data = tomllib.loads(codex)
                    self.assertEqual(data["name"], role["name"])
                    self.assertEqual(data["description"], role["description"])
                    self.assertEqual(data["developer_instructions"].strip(), role["instructions"])
                    self.assertEqual(data.get("sandbox_mode"), "read-only" if role["read_only"] else None)
                else:
                    self.assertIn(f"name = {json.dumps(role['name'])}", codex)
                    self.assertEqual('sandbox_mode = "read-only"' in codex, role["read_only"])

                opencode = setup.render_opencode(role)
                meta = frontmatter(opencode)
                self.assertEqual(meta["mode"], "subagent")
                self.assertEqual(json.loads(meta["description"]), role["description"])
                self.assertEqual("effect: deny" in opencode, role["read_only"])
                self.assertTrue(opencode.rstrip().endswith(role["instructions"]))

                antigravity = setup.render_antigravity(role)
                meta = frontmatter(antigravity)
                self.assertEqual((meta["name"], meta["subagent"], meta["mainAgent"]),
                                 (role["name"], "true", "false"))
                self.assertEqual(json.loads(meta["description"]), role["description"])
                self.assertTrue(antigravity.rstrip().endswith(role["instructions"]))

    def test_python_syntax_and_browser_template(self) -> None:
        targets = [
            *sorted((SKILL_ROOT / "assets" / "design-flow").glob("*.py")),
            SETUP_SCRIPT,
            COLLECT_SCRIPT,
            CHECK_UPDATE_SCRIPT,
            PLAN_TO_DEMO_SCRIPT,
        ]
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            for idx, path in enumerate(targets):
                py_compile.compile(str(path), cfile=str(Path(tmp) / f"mod_{idx}.pyc"), doraise=True)
        scripts = [
            SKILL_ROOT / "assets" / "templates" / "browser-check.example.mjs",
            SKILL_ROOT / "scripts" / "finalize_single_html.mjs",
        ]
        node = shutil.which("node")
        if node:
            for script in scripts:
                check = subprocess.run([node, "--check", str(script)], capture_output=True, text=True, check=False)
                self.assertEqual(check.returncode, 0, check.stdout + check.stderr)

    def test_demo_prototype_spec_is_framework_native_and_clean(self) -> None:
        self.assertFalse((SKILL_ROOT / "assets" / "demo-kit").exists(), "旧原生 demo-kit 应已移除")
        self.assertFalse((SKILL_ROOT / "scripts" / "demo_verify.mjs").exists(), "旧脚本回放校验应已移除")
        self.assertTrue((SKILL_ROOT / "scripts" / "finalize_single_html.mjs").is_file())
        for rel in (
            "examples/demo-react/package.json",
            "examples/demo-react/vite.config.ts",
            "examples/demo-react/src/demo/flows.ts",
            "examples/demo-react/src/demo/DemoShell.tsx",
            "examples/demo-react/src/pages/DesignOverview.tsx",
            "examples/demo-vue/package.json",
            "examples/demo-vue/vite.config.ts",
            "examples/demo-vue/src/demo/flows.ts",
            "examples/demo-vue/src/demo/DemoShell.vue",
            "examples/demo-vue/src/pages/DesignOverview.vue",
        ):
            self.assertTrue((SKILL_ROOT / rel).is_file(), f"缺少预设样例文件：{rel}")
        spec_text = (SKILL_ROOT / "references" / "demo-prototype.md").read_text(encoding="utf-8")
        for keyword in ("React", "Vue", "交互", "画布", "flows.ts", "DemoShell", "demo-ui=0", "finalize_single_html.mjs", "220–520px", "缩进"):
            self.assertIn(keyword, spec_text)
        for shell_rel in ("examples/demo-react/src/demo/DemoShell.tsx", "examples/demo-vue/src/demo/DemoShell.vue"):
            shell_text = (SKILL_ROOT / shell_rel).read_text(encoding="utf-8")
            self.assertIn("demo-shell-resizer", shell_text, f"{shell_rel} 缺少侧栏拖拽手柄")
            self.assertIn('role="separator"', shell_text, f"{shell_rel} 缺少无障碍分隔线角色")
        for css_rel in ("examples/demo-react/src/demo/demo-shell.css", "examples/demo-vue/src/demo/demo-shell.css"):
            css_text = (SKILL_ROOT / css_rel).read_text(encoding="utf-8")
            self.assertIn(".demo-shell-resizer", css_text, f"{css_rel} 缺少拖拽手柄样式")
            self.assertIn("min-width: 18px;", css_text, f"{css_rel} 缺少章节编号固定列宽")
            self.assertIn("padding: 6px 10px 6px 32px;", css_text, f"{css_rel} 缺少页面项层级缩进")
        readme = (SKILL_ROOT / "assets" / "templates" / "demo-readme.md").read_text(encoding="utf-8")
        self.assertIn("交互", readme)
        self.assertIn("画布", readme)
        self.assertIn("拖拽", readme)

    @unittest.skipUnless(shutil.which("node"), "Node.js is required for finalize_single_html tests")
    def test_finalize_single_html_inlines_assets_and_moves_script(self) -> None:
        script = SKILL_ROOT / "scripts" / "finalize_single_html.mjs"
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            dist = Path(tmp) / "dist-demo"
            (dist / "icons").mkdir(parents=True)
            (dist / "favicon.svg").write_text("<svg xmlns='http://www.w3.org/2000/svg'></svg>", encoding="utf-8")
            (dist / "icons" / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n")
            (dist / "index.html").write_text(
                '<!doctype html><html><head>'
                '<link rel="icon" href="./favicon.svg">'
                '<script type="module" crossorigin>const base = import.meta.url; window.__img = "icons/logo.png";</script>'
                '</head><body><div id="root"></div></body></html>\n',
                encoding="utf-8",
            )
            exported = Path(tmp) / "out" / "app-demo.html"
            proc = subprocess.run(
                ["node", str(script), "--dir", str(dist), "--output", str(exported)],
                capture_output=True, text=True, check=False,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertTrue(exported.is_file())
            result = exported.read_text(encoding="utf-8")
            self.assertIn("data:image/svg+xml;base64,", result)
            self.assertIn("data:image/png;base64,", result)
            self.assertNotIn("type=\"module\"", result)
            self.assertNotIn("import.meta.url", result)
            self.assertIn("document.baseURI", result)
            self.assertLess(result.index('<div id="root"></div>'), result.index("<script>const base = document.baseURI"))
            self.assertFalse((dist / "favicon.svg").exists())
            self.assertFalse((dist / "icons").exists())

    def test_setup_agents_for_each_harness(self) -> None:
        expected = {
            "codex": (".codex/agents", ".toml"),
            "opencode": (".opencode/agents", ".md"),
            "antigravity": (".agents/agents", ".md"),
        }
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            project = Path(tmp) / "proj"
            project.mkdir()

            self.assertNotEqual(run_setup("--mode", "agents", "--target", str(project)).returncode, 0)
            dry = run_setup("--mode", "agents", "--harness", "all", "--target", str(project), "--dry-run")
            self.assertEqual(dry.returncode, 0, dry.stderr)
            self.assertEqual(list(project.iterdir()), [])

            first = run_setup("--mode", "agents", "--harness", "all", "--target", str(project))
            self.assertEqual(first.returncode, 0, first.stderr)
            for harness, (directory, suffix) in expected.items():
                for role in EXPECTED_ROLES:
                    path = project / directory / f"{role}{suffix}"
                    self.assertEqual(path.read_text(encoding="utf-8"),
                                     setup.RENDERERS[harness](setup.load_role(setup.ROLES_DIR / f"{role}.md")))
            config_file = project / ".codex" / "config.toml"
            self.assertTrue(config_file.is_file())
            self.assertFalse((project / ".opencode" / "config.toml").exists())

            custom_config = "# custom\n[agents]\nenabled = true\nmax_concurrent_threads_per_session = 4\n"
            config_file.write_text(custom_config, encoding="utf-8")
            custom_agent = project / ".opencode" / "agents" / "code_reviewer.md"
            custom_agent.write_text("# custom\n", encoding="utf-8")

            second = run_setup("--mode", "agents", "--harness", "codex", "--harness", "opencode",
                               "--target", str(project))
            self.assertEqual(second.returncode, 0, second.stderr)
            self.assertEqual(config_file.read_text(encoding="utf-8"), custom_config)
            self.assertEqual(custom_agent.read_text(encoding="utf-8"), "# custom\n")

            forced = run_setup("--mode", "agents", "--harness", "opencode", "--target", str(project), "--force")
            self.assertEqual(forced.returncode, 0, forced.stderr)
            self.assertIn("mode: subagent", custom_agent.read_text(encoding="utf-8"))

            home = Path(tmp) / "home"
            home.mkdir()
            env = {**os.environ, "HOME": str(home)}
            self.assertNotEqual(run_setup("--mode", "agents", "--harness", "codex", "--scope", "global",
                                          "--target", str(project), env=env).returncode, 0)
            global_run = run_setup("--mode", "agents", "--harness", "all", "--scope", "global", env=env)
            self.assertEqual(global_run.returncode, 0, global_run.stderr)
            self.assertTrue((home / ".codex/agents/code_reviewer.toml").is_file())
            self.assertTrue((home / ".codex/config.toml").is_file())
            self.assertTrue((home / ".config/opencode/agents/code_reviewer.md").is_file())
            self.assertTrue((home / ".gemini/config/agents/code_reviewer.md").is_file())

    def test_setup_merge_config_and_update_gitignore(self) -> None:
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            project = Path(tmp) / "merge-app"
            (project / ".codex").mkdir(parents=True)
            config_file = project / ".codex" / "config.toml"
            config_file.write_text('model = "example"\n', encoding="utf-8")
            gitignore = project / ".gitignore"
            gitignore.write_text("node_modules/\n", encoding="utf-8")
            args = ("--mode", "full", "--harness", "codex", "--target", str(project),
                    "--merge-config", "--update-gitignore")

            dry = run_setup(*args, "--dry-run")
            self.assertEqual(dry.returncode, 0, dry.stderr)
            self.assertEqual(config_file.read_text(encoding="utf-8"), 'model = "example"\n')
            self.assertEqual(gitignore.read_text(encoding="utf-8"), "node_modules/\n")

            apply = run_setup(*args)
            self.assertEqual(apply.returncode, 0, apply.stderr)
            merged_cfg = config_file.read_text(encoding="utf-8")
            self.assertIn('model = "example"', merged_cfg)
            self.assertIn("[agents]", merged_cfg)
            merged_ignore = gitignore.read_text(encoding="utf-8")
            for entry in ("node_modules/", ".design-flow/iterations/", ".design-flow/runs/", ".design-flow/run.lock"):
                self.assertIn(entry, merged_ignore)

            again = run_setup(*args)
            self.assertEqual(again.returncode, 0, again.stderr)
            self.assertEqual(config_file.read_text(encoding="utf-8"), merged_cfg)
            self.assertEqual(gitignore.read_text(encoding="utf-8"), merged_ignore)

    def test_setup_full_preserves_user_inputs(self) -> None:
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            project = Path(tmp) / "app"
            project.mkdir()

            install = run_setup("--mode", "full", "--target", str(project))
            self.assertEqual(install.returncode, 0, install.stderr)
            flow_dir = project / ".design-flow"
            for name in (
                "iterate.py", "run.py", "source_snapshot.py", "iteration.md", "iteration.schema.json",
                "brief.md", "references.json", "plan.md", "browser-check.example.mjs",
            ):
                self.assertTrue((flow_dir / name).is_file(), f"缺少 {name}")
            for role in EXPECTED_ROLES:
                self.assertEqual((flow_dir / "roles" / f"{role}.md").read_bytes(),
                                 (setup.ROLES_DIR / f"{role}.md").read_bytes())
            self.assertTrue((project / "DESIGN.md").is_file())
            for directory in (".codex", ".opencode", ".agents"):
                self.assertFalse((project / directory).exists(), f"未指定 --harness 时不应创建 {directory}")

            user_inputs = {
                flow_dir / "brief.md": "# My Custom Brief\n",
                flow_dir / "references.json": '{"references": [{"id": "custom"}]}\n',
                flow_dir / "plan.md": "# My Custom Plan\n",
                project / "DESIGN.md": "# My Custom DESIGN\n",
            }
            for path, text in user_inputs.items():
                path.write_text(text, encoding="utf-8")
            (flow_dir / "iterate.py").write_text("# outdated\n", encoding="utf-8")

            upgrade = run_setup("--mode", "full", "--harness", "antigravity", "--target", str(project), "--force")
            self.assertEqual(upgrade.returncode, 0, upgrade.stderr)
            for path, text in user_inputs.items():
                self.assertEqual(path.read_text(encoding="utf-8"), text)
            self.assertEqual((flow_dir / "iterate.py").read_bytes(),
                             (SKILL_ROOT / "assets" / "design-flow" / "iterate.py").read_bytes())
            self.assertTrue((project / ".agents/agents/qa_reviewer.md").is_file())
            self.assertFalse(any(SKILL_ROOT.glob("scripts/__pycache__")))
            self.assertFalse(any(SKILL_ROOT.glob("assets/**/__pycache__")))

    def test_version_file_and_flag(self) -> None:
        version_file = SKILL_ROOT / "VERSION"
        self.assertTrue(version_file.is_file(), "缺少 VERSION 文件")
        version = version_file.read_text(encoding="utf-8").strip()
        self.assertRegex(version, r"^\d+\.\d+\.\d+$", "VERSION 必须是单行 x.y.z")
        self.assertEqual(setup.load_skill_version(), version)

        proc = run_setup("--version")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn(version, proc.stdout)

        # 不带 --version 时仍要求 --mode。
        self.assertNotEqual(run_setup("--dry-run").returncode, 0)

    def test_full_install_writes_version_stamp(self) -> None:
        version = setup.load_skill_version()
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            project = Path(tmp) / "app"
            project.mkdir()

            dry = run_setup("--mode", "full", "--target", str(project), "--dry-run")
            self.assertEqual(dry.returncode, 0, dry.stderr)
            self.assertFalse((project / ".design-flow").exists(), "dry-run 不应写版本戳")

            install = run_setup("--mode", "full", "--harness", "codex", "--target", str(project))
            self.assertEqual(install.returncode, 0, install.stderr)
            stamp_path = project / ".design-flow" / "version.json"
            stamp = json.loads(stamp_path.read_text(encoding="utf-8"))
            self.assertEqual(stamp["skill"], "frontend-design-workflow")
            self.assertEqual(stamp["version"], version)
            self.assertEqual(stamp["harnesses"], ["codex"])
            self.assertEqual(Path(stamp["skill_path"]), SKILL_ROOT)
            datetime.fromisoformat(stamp["installed_at"])

            # 同版本重复装配给出一致提示，不重写版本戳。
            same = run_setup("--mode", "full", "--target", str(project))
            self.assertEqual(same.returncode, 0, same.stderr)
            self.assertIn("[一致] 版本戳", same.stdout)

            # 旧版本戳不静默改写，提示已装配版本与当前版本。
            stale = {**stamp, "version": "0.0.1", "harnesses": []}
            stamp_path.write_text(json.dumps(stale, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            kept = run_setup("--mode", "full", "--target", str(project))
            self.assertEqual(kept.returncode, 0, kept.stderr)
            self.assertIn("0.0.1", kept.stdout)
            self.assertIn(version, kept.stdout)
            self.assertEqual(json.loads(stamp_path.read_text(encoding="utf-8"))["version"], "0.0.1")

            # --force 才升级版本戳，并记录本次装配的 harness。
            upgraded = run_setup("--mode", "full", "--harness", "opencode", "--target", str(project), "--force")
            self.assertEqual(upgraded.returncode, 0, upgraded.stderr)
            fresh = json.loads(stamp_path.read_text(encoding="utf-8"))
            self.assertEqual(fresh["version"], version)
            self.assertEqual(fresh["harnesses"], ["opencode"])

    @unittest.skipUnless(shutil.which("git"), "Git is required for check_update tests")
    def test_check_update_git_cache_fallback_and_project_stamp(self) -> None:
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            root = Path(tmp)
            remote_bare = root / "remote.git"
            work_repo = root / "skill-git"
            cache_file = root / "cache.json"
            git = lambda cwd, *args: subprocess.run(
                ["git", "-C", str(cwd), *args], check=True, capture_output=True, text=True
            )

            subprocess.run(["git", "init", "-q", "--bare", str(remote_bare)], check=True, capture_output=True)
            work_repo.mkdir()
            git(work_repo, "init", "-q", "-b", "main")
            git(work_repo, "config", "user.email", "t@example.com")
            git(work_repo, "config", "user.name", "T")
            (work_repo / "VERSION").write_text("2.0.0\n", encoding="utf-8")
            git(work_repo, "add", "VERSION")
            git(work_repo, "commit", "-q", "-m", "v2.0.0")
            git(work_repo, "remote", "add", "origin", str(remote_bare))
            git(work_repo, "tag", "v2.0.0")
            git(work_repo, "push", "-q", "origin", "main", "--tags")

            # 远端推送一个更新的 tag v2.2.0，但本地仍停在 2.0.0。
            other = root / "other"
            subprocess.run(["git", "clone", "-q", str(remote_bare), str(other)], check=True, capture_output=True)
            git(other, "config", "user.email", "t@example.com")
            git(other, "config", "user.name", "T")
            (other / "VERSION").write_text("2.2.0\n", encoding="utf-8")
            git(other, "add", "VERSION")
            git(other, "commit", "-q", "-m", "v2.2.0")
            git(other, "tag", "v2.2.0")
            git(other, "push", "-q", "origin", "main", "--tags")

            env_clean = {k: v for k, v in os.environ.items() if k != "FDW_NO_UPDATE_CHECK"}
            run_check = lambda *args, env=env_clean: subprocess.run(
                [sys.executable, str(CHECK_UPDATE_SCRIPT), *args],
                capture_output=True, text=True, check=False, env=env,
            )

            # 1) 首次查询命中 git remote，检测到 v2.2.0 更新并写入缓存。
            first = run_check("--skill-root", str(work_repo), "--cache-file", str(cache_file), "--json")
            self.assertEqual(first.returncode, 0, first.stderr)
            data1 = json.loads(first.stdout)
            self.assertEqual(data1["status"], "update_available")
            self.assertEqual(data1["current"], "2.0.0")
            self.assertEqual(data1["latest"], "2.2.0")
            self.assertFalse(data1["cached"])
            self.assertIn("git -C", data1["upgrade_command"])
            self.assertTrue(cache_file.is_file())

            # 2) 再次查询命中缓存，且 --quiet 会输出更新提醒。
            second = run_check("--skill-root", str(work_repo), "--cache-file", str(cache_file), "--quiet")
            self.assertEqual(second.returncode, 0, second.stderr)
            self.assertIn("v2.2.0", second.stdout)
            self.assertIn("v2.0.0", second.stdout)

            # 3) 本地升级到 2.2.0 后，即便命中同一缓存也立即显示 up_to_date，--quiet 静默。
            (work_repo / "VERSION").write_text("2.2.0\n", encoding="utf-8")
            third = run_check("--skill-root", str(work_repo), "--cache-file", str(cache_file), "--json")
            data3 = json.loads(third.stdout)
            self.assertEqual(data3["status"], "up_to_date")
            self.assertTrue(data3["cached"])
            quiet_ok = run_check("--skill-root", str(work_repo), "--cache-file", str(cache_file), "--quiet")
            self.assertEqual(quiet_ok.returncode, 0)
            self.assertEqual(quiet_ok.stdout.strip(), "")

            # 4) 非 Git 副本走 --version-url 兜底；不可达时静默降级且退出码为 0。
            plain_skill = root / "skill-copy"
            plain_skill.mkdir()
            (plain_skill / "VERSION").write_text("2.0.0\n", encoding="utf-8")
            remote_ver = root / "remote-VERSION"
            remote_ver.write_text("2.3.0\n", encoding="utf-8")
            fallback = run_check(
                "--skill-root", str(plain_skill),
                "--version-url", remote_ver.as_uri(),
                "--cache-file", str(root / "copy-cache.json"),
                "--json",
            )
            self.assertEqual(fallback.returncode, 0, fallback.stderr)
            fb_data = json.loads(fallback.stdout)
            self.assertEqual(fb_data["status"], "update_available")
            self.assertEqual(fb_data["latest"], "2.3.0")

            offline = run_check(
                "--skill-root", str(plain_skill),
                "--version-url", (root / "missing-VERSION").as_uri(),
                "--cache-file", str(root / "offline-cache.json"),
                "--quiet",
            )
            self.assertEqual(offline.returncode, 0, offline.stderr)
            self.assertEqual(offline.stdout.strip(), "")

            # 5) 环境变量禁用远端检查时，仍能检测业务项目 .design-flow/version.json 落后，且 setup_workflow --check-update 联通。
            project = root / "biz-proj"
            (project / ".design-flow").mkdir(parents=True)
            (project / ".design-flow" / "version.json").write_text(
                json.dumps({"skill": "frontend-design-workflow", "version": "1.0.0"}) + "\n",
                encoding="utf-8",
            )
            env_disabled = {**env_clean, "FDW_NO_UPDATE_CHECK": "1"}
            proj_quiet = run_check(
                "--skill-root", str(work_repo),
                "--project", str(project),
                "--quiet",
                env=env_disabled,
            )
            self.assertEqual(proj_quiet.returncode, 0, proj_quiet.stderr)
            self.assertIn("项目待升级", proj_quiet.stdout)
            self.assertIn("v1.0.0", proj_quiet.stdout)

            via_setup = run_setup("--check-update", "--target", str(project), env=env_disabled)
            self.assertEqual(via_setup.returncode, 0, via_setup.stderr)
            self.assertIn("项目待升级", via_setup.stdout)

    def test_demo_card_delivery(self) -> None:
        example = SKILL_ROOT / "assets/templates/demo.example.json"
        card = json.loads(example.read_text(encoding="utf-8"))
        for key in ("branch", "title", "description", "platform", "features"):
            self.assertTrue(card[key])
        self.assertIn(card["framework"], {"react", "vue", "both"})
        self.assertIn(card["status"], {"draft", "review", "approved", "archived"})
        self.assertTrue(card["prd"]["url"].startswith("https://"))
        ids = [item["id"] for item in card["variants"]]
        self.assertEqual(len(ids), len(set(ids)))
        for name in ("SKILL.md", "references/demo-prototype.md", "assets/templates/demo-readme.md"):
            self.assertIn("demo.json", (SKILL_ROOT / name).read_text(encoding="utf-8"))

    def test_plan_to_demo_parses_task_table(self) -> None:
        script = SKILL_ROOT / "scripts" / "plan_to_demo.py"
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            plan = Path(tmp) / "agent-list" / "plan.md"
            plan.parent.mkdir()
            template = (SKILL_ROOT / "assets" / "templates" / "plan.md").read_text(encoding="utf-8")
            rows = (
                "| T1 | PRD 3.1 展示描述<br>现状：无描述 | [列表](briefs/T1.md)展示 `描述` | 无 | 进入列表看到描述 | 设计中 | `briefs/T1.md` | | |\n"
                "| T2 | 支持 a \\| b 两种排序 | **排序** | T1 | 切换排序 | 待排期 | | | |\n"
            )
            # 只在「任务清单」小节里替换第一张表的空行，前面还有同样形状的空行。
            head, tail = template.split("## 任务清单", 1)
            plan.write_text(head + "## 任务清单" + re.sub(r"(?m)^\|(?: *\|)+ *$", rows.rstrip("\n"), tail, count=1),
                            encoding="utf-8")
            proc = subprocess.run([sys.executable, str(script), "--plan", str(plan)],
                                  capture_output=True, text=True, check=False)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            data = json.loads(proc.stdout)
            self.assertEqual(data["title"], "需求交付清单 · agent-list")
            self.assertEqual([task["id"] for task in data["tasks"]], ["T1", "T2"])
            first, second = data["tasks"]
            self.assertEqual(first["requirement"], "PRD 3.1 展示描述\n现状：无描述")
            self.assertEqual(first["deliverable"], "列表展示 描述")
            self.assertEqual(first["brief"], "briefs/T1.md")
            self.assertNotIn("latest_run", first)
            self.assertEqual(second["requirement"], "支持 a | b 两种排序")
            self.assertEqual(second["deliverable"], "排序")

            output = Path(tmp) / "out" / "plan.js"
            proc = subprocess.run([sys.executable, str(script), "--plan", str(plan), "--format", "global",
                                   "--output", str(output)], capture_output=True, text=True, check=False)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertTrue(output.read_text(encoding="utf-8").startswith("window.DEMO_PLAN = {"))

            plan.write_text(template, encoding="utf-8")
            empty = subprocess.run([sys.executable, str(script), "--plan", str(plan)],
                                   capture_output=True, text=True, check=False)
            self.assertNotEqual(empty.returncode, 0)
            self.assertIn("任务编号", empty.stderr)

    def test_plan_to_demo_edge_cases(self) -> None:
        script = SKILL_ROOT / "scripts" / "plan_to_demo.py"
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            plan = Path(tmp) / "topic" / "plan.md"
            plan.parent.mkdir()
            plan.write_text(
                "# 清单\n\n```markdown\n| 任务编号 | 需求与现状 |\n|-|-|\n| EX | 代码块示例 |\n```\n\n## 任务清单\n\n"
                "|任务编号|需求与现状|交付结果|\n|-|:-:|-|\n"
                "| T1 | 用 `<Select>` 替换 <select>，a<5 且 b>3，见 <https://x.cn/d> | 支持 `a|b` |\n",
                encoding="utf-8")
            proc = subprocess.run([sys.executable, str(script), "--plan", str(plan)],
                                  capture_output=True, text=True, check=False, cwd=Path(tmp).parent.parent)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            data = json.loads(proc.stdout)
            self.assertEqual([task["id"] for task in data["tasks"]], ["T1"])
            self.assertEqual(data["tasks"][0]["requirement"], "用 <Select> 替换 <select>，a<5 且 b>3，见 https://x.cn/d")
            self.assertEqual(data["tasks"][0]["deliverable"], "支持 a|b")
            self.assertFalse(Path(data["source"]).is_absolute())

            plan.write_text("## 任务清单\n\n| 任务编号 | 前置依赖 |\n| --- | --- |\n| T1 | T1|T2 |\n", encoding="utf-8")
            bad = subprocess.run([sys.executable, str(script), "--plan", str(plan)],
                                 capture_output=True, text=True, check=False)
            self.assertNotEqual(bad.returncode, 0)
            self.assertIn("第 4 行", bad.stderr)

    def test_codex_config_agents_detection(self) -> None:
        cases = {
            "agents.enabled = true\n": True,
            "agents = { enabled = true }\n": True,
            "[ agents ]\nenabled = true\n": True,
            "[agents.extra]\na = 1\n": True,
            'model = "agents"\n[profiles.agents]\na = 1\n': False,
            "# [agents]\n": False,
        }
        for text, expected in cases.items():
            with self.subTest(text=text):
                self.assertEqual(setup._has_agents_key(text), expected)

    @unittest.skipUnless(shutil.which("git"), "Git is required for collect_review_context tests")
    def test_collect_review_context_base_and_errors(self) -> None:
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            repo = Path(tmp)
            git = lambda *args: subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)
            git("init", "-q", "-b", "main")
            git("config", "user.email", "t@example.com")
            git("config", "user.name", "T")
            (repo / "a.txt").write_text("a\n", encoding="utf-8")
            git("add", ".")
            git("commit", "-q", "-m", "init")
            git("checkout", "-q", "-b", "feat")
            (repo / "b.txt").write_text("b\n", encoding="utf-8")
            git("add", "b.txt")
            git("commit", "-q", "-m", "b")
            (repo / "a.txt").write_text("a\nchanged\n", encoding="utf-8")
            run = lambda *args: subprocess.run([sys.executable, str(COLLECT_SCRIPT), "--project", str(repo), *args],
                                               capture_output=True, text=True, check=False)
            ok = run("--base", "main")
            self.assertEqual(ok.returncode, 0, ok.stderr)
            self.assertIn("A\tb.txt", ok.stdout)
            self.assertIn("M\ta.txt", ok.stdout)
            bad = run("--base", "no-such-branch")
            self.assertNotEqual(bad.returncode, 0)
            self.assertIn("no-such-branch", bad.stderr)

    @unittest.skipUnless(shutil.which("git"), "Git is required for collect_review_context tests")
    def test_collect_review_context_readonly(self) -> None:
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            subprocess.run(["git", "init", "-q", str(repo)], check=True, capture_output=True)
            subprocess.run(["git", "-C", str(repo), "config", "user.email", "test@example.com"], check=True)
            subprocess.run(["git", "-C", str(repo), "config", "user.name", "Test User"], check=True)
            tracked = repo / "app.ts"
            tracked.write_text("export const v = 1;\n", encoding="utf-8")
            subprocess.run(["git", "-C", str(repo), "add", "app.ts"], check=True)
            subprocess.run(["git", "-C", str(repo), "commit", "-q", "-m", "init"], check=True)

            tracked.write_text("export const v = 2;\n", encoding="utf-8")
            (repo / "new-panel.tsx").write_text("export const Panel = () => null;\n", encoding="utf-8")
            status = ["git", "-C", str(repo), "status", "-sb"]
            before_status = subprocess.run(status, capture_output=True, text=True, check=True).stdout

            out_file = Path(tmp) / "context.md"
            proc = subprocess.run(
                [sys.executable, str(COLLECT_SCRIPT), "--project", str(repo), "--output", str(out_file)],
                capture_output=True, text=True, check=False,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            text = out_file.read_text(encoding="utf-8")
            self.assertIn("app.ts", text)
            self.assertIn("new-panel.tsx", text)
            self.assertEqual(before_status, subprocess.run(status, capture_output=True, text=True, check=True).stdout)


if __name__ == "__main__":
    unittest.main()
