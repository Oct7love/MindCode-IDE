/**
 * E2E 测试辅助工具
 * 封装 Electron 应用启动、等待、常用断言
 */

import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import path from "path";
import fs from "fs";
import os from "os";

/** 启动 MindCode Electron 应用（需先 npm run build） */
export async function launchApp(
  profile?: string,
): Promise<{ app: ElectronApplication; page: Page }> {
  const mainEntry = path.join(__dirname, "../../../dist/main/main/index.js");
  if (!fs.existsSync(mainEntry)) {
    throw new Error(`构建产物不存在: ${mainEntry}\n请先执行 npm run build`);
  }

  // GitHub Linux runner 的 Chromium sandbox 不可用；仅 CI 追加，不改变发行版启动参数。
  const ciArgs = process.env.CI === "true" ? ["--no-sandbox"] : [];

  // 缺省也隔离用户目录，避免 UI 测试导入或更新真实供应商配置。
  const temp = profile ? undefined : fs.mkdtempSync(path.join(os.tmpdir(), "mindcode-e2e-"));
  const app = await electron.launch({
    args: [mainEntry, ...ciArgs, "--user-data-dir=" + (profile ?? temp)],
    env: {
      ...process.env,
      NODE_ENV: "production",
      E2E_TEST: "true",
      // 不从启动环境或应用 .env 导入开发者的真实凭据。
      MINDCODE_CLAUDE_API_KEY: "",
      MINDCODE_OPENAI_API_KEY: "",
    },
  });

  if (temp)
    app.once("close", () => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 }));
  // 等待第一个 BrowserWindow 创建
  const page = await app.firstWindow();

  // 等待页面加载完成
  await page.waitForLoadState("domcontentloaded");

  return { app, page };
}

/** 安全关闭应用 */
export async function closeApp(app: ElectronApplication): Promise<void> {
  // 用例可能留下未保存的编辑（如 editor-tab-integrity 结束时 B.txt 未保存），应用会弹原生确认框拦住退出；
  // destroy() 不触发 beforeunload，直接关掉窗口。
  try {
    await app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) win.destroy();
    });
  } catch {
    // 窗口全部关闭后应用可能已经退出
  }
  try {
    await app.close();
  } catch {
    // 忽略关闭时的错误
  }
}

/** 等待元素可见 */
export async function waitForVisible(page: Page, selector: string, timeout = 10000): Promise<void> {
  await page.waitForSelector(selector, { state: "visible", timeout });
}
