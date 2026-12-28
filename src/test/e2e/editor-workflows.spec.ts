import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchApp, closeApp } from "./helpers";

test("工作区索引、TSX、设置、文件编码和 Git 放弃更改", async () => {
  test.setTimeout(60_000);
  const workspace = mkdtempSync(join(tmpdir(), "mindcode-editor-"));
  const profile = mkdtempSync(join(tmpdir(), "mindcode-profile-"));
  const git = (...args: string[]): void => {
    execFileSync("git", args, { cwd: workspace });
  };
  const text = join(workspace, "intro.txt");
  const gbk = Buffer.from([0xd6, 0xd0, 0xce, 0xc4]);
  git("init", "-q");
  // 真实代码都会引用依赖和 Node 全局变量，编辑器读不到它们的类型，也不能标成错误。
  writeFileSync(
    join(workspace, "App.tsx"),
    'import { useState } from "react";\nexport function View() { useState(Buffer.from("你好，世界")); return <main />; }',
  );
  writeFileSync(join(workspace, "Broken.tsx"), "export const broken = <div><span></div>;");
  writeFileSync(text, gbk);
  git("add", "intro.txt");
  const { app, page } = await launchApp(profile);
  page.setDefaultTimeout(8000);
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  try {
    await page.evaluate((root) => localStorage.setItem("mindcode.workspace", root), workspace);
    await page.reload();
    await page.getByTestId("tree-node-App.tsx").click();
    await expect(page.locator(".view-lines")).toContainText("View");
    await expect(page.locator(".view-lines .unicode-highlight")).toHaveCount(0);
    await expect(page.locator(".status-index")).toContainText("已索引 2 个文件", {
      timeout: 15000,
    });
    // 语法错误要等检查跑完才出现：先看到坏文件报错，再确认正常文件一个都没有。
    await page.getByTestId("tree-node-Broken.tsx").click();
    await expect(page.getByTestId("status-errors")).toBeVisible();
    await page.getByTestId("editor-tab-close-Broken.tsx").click();
    await expect(page.getByTestId("editor-tab-Broken.tsx")).toHaveCount(0);
    await expect(page.getByTestId("status-errors")).toHaveCount(0);
    expect(
      (await page.evaluate(() => window.mindcode.index.searchSymbols("View"))).data?.length,
    ).toBeGreaterThan(0);
    await expect(page.getByTestId("activity-debug")).toHaveCount(0);

    await page.getByTestId("activity-settings").click();
    await page.getByLabel("字号", { exact: true }).fill("20");
    await page.getByLabel("Tab 宽度").fill("4");
    await page.getByRole("switch", { name: "行号" }).click();
    await page.getByRole("switch", { name: "自动换行" }).click();
    await page.getByRole("switch", { name: "小地图" }).click();
    await page.getByRole("switch", { name: "自动索引" }).click();
    await page.getByRole("switch", { name: "自动审查" }).click();
    await expect(page.getByTestId("tree-node-App.tsx")).toBeVisible();
    await page.getByTestId("editor-tab-App.tsx").click();
    await expect(page.getByTestId("editor-tab-设置")).toBeVisible();
    await expect(page.locator(".view-lines")).toHaveCSS("font-size", "20px");
    await expect(page.locator(".line-numbers")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /更改缩进设置/ })).toContainText("4");

    await expect(page.locator(".monaco-editor .minimap")).not.toBeVisible();
    await page.getByTestId("activity-explorer").click();
    await page.getByTestId("tree-node-intro.txt").click();
    const picker = page.getByRole("button", { name: /选择文件编码/ });
    await expect(picker).toHaveText("GBK");
    await page.getByTestId("activity-git").click();
    await expect(page.locator('.git-file-item[title="intro.txt"]')).toHaveCount(1);
    await expect(page.getByRole("button", { name: "放弃更改 intro.txt" })).toHaveCount(0);
    await page.locator(".view-lines").click();
    // 从行首检查 Tab 宽度，行中按 Tab 只会补齐到下一个制表位。
    await page.keyboard.press("Home");
    await page.keyboard.press("Tab");
    await expect(page.locator(".view-lines")).toContainText(/^\s{4}中文/);
    await page.keyboard.press(mod + "+z");
    await page.keyboard.press("End");
    await page.keyboard.insertText("A");
    await page.keyboard.press(mod + "+s");
    await expect
      .poll(() => readFileSync(text).toString("hex"))
      .toBe(Buffer.concat([gbk, Buffer.from("A")]).toString("hex"));
    // Git 面板一直开着，保存后应自行出现未暂存的更改。
    await expect(page.getByRole("button", { name: "放弃更改 intro.txt" })).toHaveCount(1);
    await page.getByTestId("editor-tab-App.tsx").click();
    await page
      .getByRole("group", { name: "更改", exact: true })
      .locator('.git-file-item[title="intro.txt"]')
      .hover();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "放弃更改 intro.txt" }).click();
    await expect(page.getByRole("button", { name: "放弃更改 intro.txt" })).toHaveCount(0);
    expect(readFileSync(text)).toEqual(gbk);
    expect(execFileSync("git", ["show", ":intro.txt"], { cwd: workspace })).toEqual(gbk);
    await page.getByTestId("editor-tab-intro.txt").click();
    await expect(page.locator(".view-lines")).toHaveText("中文");

    // 编辑器里有没保存的内容时，放弃更改不能盖掉它；提示条横在编辑器上方，不挤占编辑区。
    await page.locator(".view-lines").click();
    await page.keyboard.press("End");
    await page.keyboard.insertText("B");
    await page.keyboard.press(mod + "+s");
    await expect.poll(() => readFileSync(text).length).toBe(gbk.length + 1);
    await page.keyboard.insertText("C");
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await page
      .getByRole("group", { name: "更改", exact: true })
      .locator('.git-file-item[title="intro.txt"]')
      .hover();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "放弃更改 intro.txt" }).click();
    const banner = page.getByTestId("file-conflict-banner");
    await expect(banner).toBeVisible();
    await expect(page.locator(".view-lines")).toHaveText("中文BC");
    const bannerBox = (await banner.boundingBox())!;
    const editorBox = (await page.locator(".code-editor-container").boundingBox())!;
    expect(bannerBox.height).toBeLessThan(80);
    expect(editorBox.width).toBe(bannerBox.width);
    expect(editorBox.y).toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height);
    await page.getByTestId("file-conflict-reload").click();
    await expect(banner).toHaveCount(0);
    await expect(page.locator(".view-lines")).toHaveText("中文");

    await picker.click();
    await page.getByRole("option", { name: "UTF-8 with BOM" }).click();
    await page.keyboard.press(mod + "+s");
    await expect.poll(() => readFileSync(text).toString("hex")).toBe("efbbbfe4b8ade69687");
    await page.reload();
    await page.getByTestId("tree-node-App.tsx").click();
    await expect(page.locator(".view-lines")).toHaveCSS("font-size", "20px");
    await page.getByTestId("activity-settings").click();
    await expect(page.getByRole("switch", { name: "自动审查" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByRole("switch", { name: "自动索引" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(page.getByRole("switch", { name: "自动换行" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByRole("switch", { name: "小地图" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await page.waitForTimeout(3500);
    await expect(page.locator(".status-index")).toHaveCount(0);
  } finally {
    await closeApp(app);
    rmSync(workspace, { force: true, recursive: true });
    rmSync(profile, { force: true, recursive: true });
  }
});

test("本地审查的一键修复同步更新工作树和暂存区", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "mindcode-review-"));
  const profile = mkdtempSync(join(tmpdir(), "mindcode-profile-"));
  const file = join(workspace, "review.js");
  execFileSync("git", ["init", "-q"], { cwd: workspace });
  writeFileSync(file, "var count = 1;\n");
  execFileSync("git", ["add", "review.js"], { cwd: workspace });
  const { app, page } = await launchApp(profile);
  try {
    await page.evaluate((root) => localStorage.setItem("mindcode.workspace", root), workspace);
    await page.reload();
    await page.getByTestId("activity-git").click();
    await page.getByRole("button", { name: "本地审查" }).click();
    await page.getByRole("button", { name: "修复", exact: true }).click();
    await expect
      .poll(() => execFileSync("git", ["show", ":review.js"], { cwd: workspace, encoding: "utf8" }))
      .toBe("const count = 1;\n");
    expect(readFileSync(file, "utf8")).toBe("const count = 1;\n");
  } finally {
    await closeApp(app);
    rmSync(workspace, { force: true, recursive: true });
    rmSync(profile, { force: true, recursive: true });
  }
});

test("欢迎页与 AI 抽屉、设置标签、输入法组合态和键盘焦点", async () => {
  test.setTimeout(45000);
  const workspace = mkdtempSync(join(tmpdir(), "mindcode-layout-"));
  const profile = mkdtempSync(join(tmpdir(), "mindcode-profile-"));
  const file = join(workspace, "demo.ts");
  writeFileSync(file, "const demo = 1;");
  const branch = "feature/" + "long-name-".repeat(10) + "done";
  execFileSync("git", ["init", "-q", "-b", branch], { cwd: workspace });
  const { app, page } = await launchApp(profile);
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  const size = async (width: number): Promise<void> => {
    const win = await app.browserWindow(page);
    await win.evaluate((w, n) => w.setContentSize(n, 700), width);
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
  };
  const composing = {
    key: "Enter",
    code: "Enter",
    isComposing: true,
    bubbles: true,
    cancelable: true,
  };
  try {
    page.setDefaultTimeout(6000);
    await size(1240);
    await expect(page.locator(".sidebar")).not.toBeVisible();
    await expect(page.getByTestId("composer-context")).toHaveCount(0);
    const input = page.getByPlaceholder("问点什么…");
    await expect(input).toBeVisible();
    await input.fill("输入法测试@");
    await input.dispatchEvent("keydown", composing);
    await expect(input).toHaveValue("输入法测试@");
    await page.getByTestId("activity-explorer").click();
    await expect(page.locator(".sidebar")).toBeVisible();
    await page.evaluate((root) => localStorage.setItem("mindcode.workspace", root), workspace);
    await page.reload();
    await page.getByTestId("tree-node-demo.ts").click();
    await expect(page.locator(".view-lines")).toContainText("demo");
    await expect(page.getByTestId("composer-context")).toBeVisible();
    await page.locator(".view-lines").click();
    await page.keyboard.press("End");
    await page.keyboard.insertText(" // draft");
    await page.getByTestId("activity-settings").click();
    await page.getByTestId("activity-settings").click();
    await expect(page.getByTestId("editor-tab-设置")).toHaveCount(1);
    await expect(page.getByTestId("tree-node-demo.ts")).toBeVisible();
    await page.keyboard.press(mod + "+s");
    expect(readFileSync(file, "utf8")).toBe("const demo = 1;");
    await page.getByTestId("editor-tab-close-设置").click();
    await expect(page.locator(".view-lines")).toContainText("draft");
    await page.locator(".view-lines").click();
    await page.keyboard.press(mod + "+z");
    await expect(page.locator(".view-lines")).not.toContainText("draft");
    await page.getByTestId("activity-search").click();
    await page.locator(".search-replace-toggle").click();
    for (const field of ["在文件中搜索", "替换为"]) {
      const search = page.getByPlaceholder(field, { exact: true });
      await search.fill("拼音测试");
      await search.dispatchEvent("keydown", composing);
      await expect(search).toHaveValue("拼音测试");
    }
    expect(readFileSync(file, "utf8")).toBe("const demo = 1;");
    await page.getByTestId("activity-explorer").click();
    await page.getByTestId("explorer-new-file").click();
    const name = page.locator(".dialog-input");
    await name.fill("新建.ts");
    await name.dispatchEvent("keydown", composing);
    await expect(name).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTestId("tree-node-demo.ts").click({ button: "right" });
    await page.locator(".file-menu-item").filter({ hasText: "删除" }).click();
    await expect(page.getByRole("button", { name: "取消", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator(".dialog :focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    for (const key of ["+p", "+Shift+P"]) {
      await page.keyboard.press(mod + key);
      const palette = page.getByTestId("command-palette");
      await expect(palette).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(palette.locator("input")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(palette).toHaveCount(0);
    }
    await size(800);
    await expect(page.locator(".ai-panel")).not.toBeVisible();
    await expect(page.locator(".sidebar")).not.toBeVisible();
    const width = async (): Promise<number> =>
      page.getByTestId("editor-area").evaluate((e) => e.clientWidth);
    await expect.poll(width).toBeGreaterThanOrEqual(700);
    const before = await width();
    await page.getByTestId("titlebar-toggle-ai").click();
    await expect(page.locator(".ai-drawer")).toBeVisible();
    expect(await width()).toBe(before);
    await page.keyboard.press("Escape");
    await expect(page.locator(".ai-drawer")).not.toBeVisible();
    const longName = page.locator(".status-branch > span");
    await expect(longName).toHaveText(branch);
    expect(
      await longName.evaluate(
        (e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === "ellipsis",
      ),
    ).toBe(true);
    await page.getByRole("button", { name: /选择文件编码/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "下次保存时" })).toBeVisible();
    await page.getByRole("button", { name: "通过编码重新打开" }).click();
    await expect(page.getByText("仅改变当前读取方式，不修改磁盘文件")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTitle("更改缩进设置").click();
    await expect(page.locator(".indent-picker")).toBeVisible();
    await page.getByTitle("更改语言模式").click();
    await expect(page.locator(".lang-ext").first()).toBeVisible();
  } finally {
    await closeApp(app);
    rmSync(workspace, { force: true, recursive: true });
    rmSync(profile, { force: true, recursive: true });
  }
});
