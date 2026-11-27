/**
 * Minimal Playwright browser-check template for `.design-flow/iterate.py --browser-check`.
 *
 * Contract:
 * - Executed by iterate.py via `node --input-type=module - <evidence_dir>` with `cwd = project`.
 * - Exit code 0 means capture succeeded (product defects go into `summary.json`, not exit code).
 * - Non-zero exit code means browser/environment startup failed.
 *
 * Customize `APP_URL`, `ROUTES`, and `VIEWPORTS` (or override via env vars `APP_URL` / `ROUTES_JSON`).
 */

import fs from "node:fs/promises";
import path from "node:path";

const evidenceDir = process.argv[2];
if (!evidenceDir) {
  console.error("缺少证据目录参数（process.argv[2]）。");
  process.exit(2);
}

const APP_URL = (process.env.APP_URL || "http://127.0.0.1:5173").replace(/\/+$/, "");
const ROUTES = process.env.ROUTES_JSON
  ? JSON.parse(process.env.ROUTES_JSON)
  : [{ name: "home", path: "/" }];

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
];

async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch (error) {
    console.error("未找到 playwright，请先在项目环境安装 playwright 及其浏览器：", error?.message || error);
    process.exit(1);
  }
}

async function main() {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  const results = [];

  try {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
      });
      const page = await context.newPage();

      for (const route of ROUTES) {
        const consoleErrors = [];
        const pageErrors = [];
        const failedRequests = [];

        const onConsole = (msg) => {
          if (msg.type() === "error") consoleErrors.push(msg.text());
        };
        const onPageError = (err) => pageErrors.push(String(err));
        const onResponse = (res) => {
          if (res.status() >= 400) {
            failedRequests.push({ url: res.url(), status: res.status() });
          }
        };

        page.on("console", onConsole);
        page.on("pageerror", onPageError);
        page.on("response", onResponse);

        const targetUrl = `${APP_URL}${route.path.startsWith("/") ? route.path : `/${route.path}`}`;
        const response = await page.goto(targetUrl, { waitUntil: "networkidle", timeout: 30000 });
        await page.evaluate(() => (document.fonts ? document.fonts.ready : Promise.resolve()));

        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const focusable = document.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          ).length;
          return {
            title: document.title,
            scrollWidth: doc.scrollWidth,
            innerWidth: window.innerWidth,
            horizontalOverflow: doc.scrollWidth > window.innerWidth + 1,
            landmarks: {
              main: document.querySelectorAll("main").length,
              nav: document.querySelectorAll("nav").length,
              h1: document.querySelectorAll("h1").length,
            },
            focusableCount: focusable,
          };
        });

        const filename = `${route.name}-${viewport.name}.png`;
        await page.screenshot({ path: path.join(evidenceDir, filename), fullPage: true });

        page.off("console", onConsole);
        page.off("pageerror", onPageError);
        page.off("response", onResponse);

        results.push({
          route: route.path,
          url: targetUrl,
          viewport: `${viewport.width}x${viewport.height}`,
          httpStatus: response ? response.status() : null,
          screenshot: filename,
          metrics,
          consoleErrors,
          pageErrors,
          failedRequests,
        });
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }

  const summary = {
    capturedAt: new Date().toISOString(),
    appUrl: APP_URL,
    results,
  };
  await fs.writeFile(
    path.join(evidenceDir, "summary.json"),
    `${JSON.stringify(summary, null, 2)}\n`,
    "utf-8"
  );
}

main().catch((error) => {
  console.error("浏览器采证启动失败：", error);
  process.exit(1);
});
