import { createServer } from "node:http";
import { once } from "node:events";
import { test, expect, type Locator } from "@playwright/test";
import { mkdirSync, writeFileSync, mkdtempSync, rmSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { inApp, seed, relay, png } from "./providerFixture";

test("四模式 · 从读文件到勾选交接、单次写入与冲突拦截", async () => {
  test.setTimeout(90000);
  const root = mkdtempSync(join(tmpdir(), "mindcode-plan-"));
  const project = join(root, "CSV-Export");
  mkdirSync(project);
  const file = join(project, "export.ts");
  const original = [
    "type Row = string[];",
    "",
    "export function exportCSV(rows: Row[]): string {",
    "  const lines = rows.map(row => row.join(','));",
    "  return lines.join('\\r\\n');",
    "}",
    "",
    "export function downloadCSV(rows: Row[]) {",
    "  const csv = exportCSV(rows);",
    "  return new Blob([csv], { type: 'text/csv;charset=utf-8' });",
    "}",
    "",
  ].join("\n");
  const written = original.replace("[csv]", "['\\uFEFF', csv]");
  writeFileSync(file, original);
  const tasks = [
    ["核对当前输出", "export.ts", "确认下载内容是否带 BOM"],
    ["调整下载编码", "export.ts", "仅下载文件添加 UTF-8 BOM"],
    ["补充中文样例", "fixtures/clients.csv", "覆盖姓名、城市和标点"],
    ["验证换行符", "export.test.ts", "原有 CRLF 保持不变"],
    ["检查表格兼容性", "docs/compat.md", "在两种表格软件中核对中文"],
    ["更新导出说明", "README.md", "说明支持的打开方式"],
  ].map(([label, path, acceptance], i) => ({
    id: String(i + 1),
    label,
    files: [path],
    acceptance,
    dependsOn: i === 1 ? ["1"] : [],
  }));
  const plan = { title: "修复 CSV 中文乱码", goal: "让导出文件在表格软件中正确显示中文。", tasks };
  const steps: (string | { name: string; args: Record<string, string> })[] = [
    { name: "workspace_readFile", args: { path: "export.ts" } },
    JSON.stringify(plan),
    { name: "workspace_writeFile", args: { path: "export.ts", content: written } },
    "已为下载文件添加 UTF-8 BOM，原有换行符不变。尚未在表格软件中验证。",
  ];
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    requests.push(raw);
    const step = steps.shift() ?? "意外请求";
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const emit = (event: unknown): void => {
      res.write("data: " + JSON.stringify(event) + "\n\n");
    };
    if (typeof step === "string") {
      emit({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: step } });
    } else {
      emit({
        type: "content_block_start",
        index: 0,
        content_block: { type: "tool_use", id: "t" + requests.length, name: step.name, input: {} },
      });
      emit({
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: JSON.stringify(step.args) },
      });
      emit({ type: "content_block_stop", index: 0 });
    }
    emit({
      type: "message_delta",
      delta: { stop_reason: typeof step === "string" ? "end_turn" : "tool_use" },
    });
    emit({ type: "message_stop" });
    res.end();
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("测试服务器未启动");
    await inApp(async ({ page, btn, picker, app }) => {
      const win = await app.browserWindow(page);
      const resize = async (width: number, height = 820): Promise<void> => {
        await win.evaluate((w, [x, y]) => w.setContentSize(x, y), [width, height]);
        await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
        if (width === 800) {
          await expect(picker).toBeHidden();
          await page.getByTestId("titlebar-toggle-ai").click();
        }
        await expect(picker).toBeVisible();
      };
      const shot = async (name: string): Promise<void> => {
        if (!process.env.MINDCODE_SHOTS) return;
        if (/^(13|14|15|16|17)/.test(name)) {
          await page.waitForTimeout(400);
          await page
            .locator(".unified-messages")
            .evaluate((el) => (el.scrollTop = el.scrollHeight));
        }
        await page.waitForTimeout(400);
        await page.screenshot({
          path: join(process.env.MINDCODE_SHOTS, name + ".png"),
          scale: "css",
        });
      };
      const mode = page.locator(".ai-mode-trigger");
      const switchTo = async (name: string): Promise<void> => {
        await mode.click();
        await page.getByRole("menuitemradio", { name, exact: true }).click();
      };
      const draft = page.locator(".ai-composer-input textarea");
      const send = async (text: string): Promise<void> => {
        await draft.fill(text);
        await draft.press("Enter");
      };
      await page.evaluate((p) => localStorage.setItem("mindcode.workspace", p), project);
      await seed(page, [
        {
          ...relay,
          name: "本地验证",
          baseUrl: "http://127.0.0.1:" + addr.port,
          models: [{ id: "claude-sonnet-5-6", enabled: true }],
        },
      ]);
      await resize(1440, 840);
      await page.getByTestId("tree-node-export.ts").dblclick();
      await mode.press("Enter");
      await expect(page.getByRole("menuitemradio", { name: "Ask" })).toBeFocused();
      await shot("01-四模式菜单");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Enter");
      await expect(mode).toHaveText("Plan");
      await send("先读 export.ts，再给出六步计划，解决导出 CSV 中文乱码。");
      const card = page.getByLabel("当前计划", { exact: true });
      await expect(card.locator("input")).toHaveCount(6);
      expect(requests[1]).toContain("downloadCSV");
      expect(requests[0]).not.toContain("workspace_writeFile");
      await shot("02-完整计划");
      const choose = (i: number): Locator => card.getByLabel(new RegExp("选择任务 " + i + " "));
      await choose(2).press("Space");
      await expect(btn("交给 Agent")).toBeDisabled();
      await expect(card).toContainText("请先补选依赖步骤 1");
      await shot("03-缺少依赖");
      await choose(1).press("Space");
      await draft.fill("先保留这张图，稍后再讨论");
      await page
        .locator(".ai-composer-actions input[type=file]")
        .setInputFiles(process.env.MINDCODE_SAMPLE || png);
      await btn("交给 Agent").click();
      await expect(mode).toHaveText("Agent");
      await draft.press("Enter");
      await expect(draft).toHaveValue("先保留这张图，稍后再讨论");
      await shot("04-交接与草稿");
      await btn("取消交接").click();
      await expect(mode).toHaveText("Plan");
      await expect(draft).toBeFocused();
      await btn("交给 Agent").click();
      await page.locator(".transfer-card summary").click();
      await shot("05-交接内容");
      expect(requests).toHaveLength(2);
      await btn("发送选中任务").click();
      await expect(btn("写入文件")).toBeEnabled();
      const outgoing = JSON.parse(requests[2]).messages.at(-1).content;
      expect(JSON.stringify(outgoing)).toContain("调整下载编码");
      expect(JSON.stringify(outgoing)).not.toMatch(/补充中文样例|先保留这张图|base64/);
      await expect(page.locator(".ai-composer-img")).toBeVisible();
      await expect(draft).toHaveValue("先保留这张图，稍后再讨论");
      expect(readFileSync(file, "utf8")).toBe(original);
      await switchTo("Ask");
      await expect(page.getByText("Agent 等待你确认 · 下一条使用 Ask")).toBeVisible();
      expect(readFileSync(file, "utf8")).toBe(original);
      await shot("06-写入确认与模式切换");
      await page.waitForTimeout(650); // 防止连续点击误确认的阅读时间
      await btn("写入文件").click();
      await expect(btn("还原 export.ts")).toBeEnabled();
      await expect(page.getByText(/尚未在表格软件中验证/).last()).toBeVisible();
      expect(readFileSync(file, "utf8")).toBe(written);
      await shot("07-待审阅");
      const mod = process.platform === "darwin" ? "Meta" : "Control";
      await page.locator(".monaco-editor .view-line").first().click();
      await page.keyboard.press("Home");
      await page.keyboard.insertText("// pending edit ");
      await expect(page.getByText(/有未保存的编辑，已暂停还原/)).toBeVisible();
      await expect(btn("还原 export.ts")).toBeDisabled();
      expect(readFileSync(file, "utf8")).toBe(written);
      await shot("18-未保存编辑");
      await page.keyboard.press(mod + "+s");
      await expect.poll(() => readFileSync(file, "utf8")).toContain("pending edit");
      await expect(page.getByText(/写入后文件内容或编码有变化/)).toBeVisible();
      const edited = written + "// 新的手动修改\n";
      writeFileSync(file, edited);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(btn("还原 export.ts")).toBeDisabled();
      await expect(btn("还原 0 个文件")).toBeDisabled();
      expect(readFileSync(file, "utf8")).toBe(edited);
      expect(requests).toHaveLength(4);
      await shot("08-外部改动拦截");
      writeFileSync(file, written);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(btn("还原 export.ts")).toBeEnabled();
      await picker.click();
      await btn("管理供应商").click();
      const enabled = page.getByRole("switch", { name: "本地验证" });
      await enabled.click();
      await expect(enabled).toHaveAttribute("aria-checked", "false");
      await expect(btn("还原 export.ts")).toBeEnabled();
      await shot("19-停用后本地还原");
      await btn("还原 export.ts").click();
      await expect(page.getByTestId("pending-changes")).toHaveCount(0);
      expect(readFileSync(file, "utf8")).toBe(original);
      await enabled.click();
      await expect(enabled).toHaveAttribute("aria-checked", "true");
      await page.getByTestId("tree-node-export.ts").dblclick();
      await expect(page.locator(".monaco-editor .view-line").first()).not.toContainText("pending");
      await expect(page.locator(".monaco-editor .view-line").first()).toContainText("Row");
      await page.getByRole("button", { name: /移除图片/ }).click();
      await draft.fill("");
      for (const name of ["Ask", "Debug", "Plan", "Agent"]) {
        await switchTo(name);
        await expect(picker).toHaveText("选择模型");
        await picker.click();
        await page.getByRole("option").first().click();
      }
      await btn("交给 Agent").click();
      await expect(page.getByText(/来源或项目不一致/)).toBeVisible();
      await expect(btn("发送选中任务")).toHaveCount(0);
      expect(requests).toHaveLength(4);
      await shot("20-配置变更暂停交接");
      await resize(1024);
      await btn("新建对话").click();
      await switchTo("Ask");
      steps.push(
        "可在下载时添加 BOM，下面只展示下载部分的示例。\n\n```ts\nconst rows = [['杭州', '中文']];\nconst data = exportCSV(rows);\nconst file = new Blob(['\\uFEFF', data]);\n```",
      );
      await send("只给我三行 TypeScript 示例，先别改文件。");
      await btn("预览差异并应用").click();
      await expect(page.getByText(/将替换整个文件/)).toBeVisible();
      await shot("09-手动应用预览");
      await btn("取消").click();
      expect(readFileSync(file, "utf8")).toBe(original);
      const transfer = page.locator(".mode-link");
      await transfer.click();
      const suggestion = page.getByLabel("交接建议");
      await suggestion.fill("仅在下载时添加 UTF-8 BOM，保留原有 CSV 序列化逻辑。");
      await shot("10-Ask选择建议");
      await btn("取消交接").click();
      expect(requests).toHaveLength(5);
      await resize(800, 720);
      await mode.press("Enter");
      await expect(page.getByRole("menuitemradio", { name: "Ask" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(mode).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(picker).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("option").first()).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(picker).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(mode).toBeFocused();
      await page.keyboard.press("Enter");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Enter");
      await expect(mode).toHaveText("Debug");
      steps.push(
        {
          name: "terminal_execute",
          args: {
            command:
              "npm run test -- export.test.ts --reporter=verbose --testNamePattern='UTF-8 CSV'",
          },
        },
        "已跳过命令，尚未验证。建议先核对导出文件的前三个字节。",
      );
      await send("先说明想运行的验证命令，等我确认。");
      await expect(btn("拒绝")).toBeVisible();
      await shot("11-Debug窄窗确认");
      await btn("拒绝").click();
      await expect(page.getByText(/已跳过命令/).last()).toBeVisible();
      expect(requests.at(-1)).toContain("用户取消");
      await shot("12-Debug拒绝命令");
      await switchTo("Plan");
      steps.push(
        JSON.stringify({ ...plan, tasks: tasks.slice(0, 2) }),
        JSON.stringify({ tasks: [{ id: "1", label: "检查示例", dependsOn: ["2"] }] }),
        JSON.stringify({ ...plan, title: "仅验证下载兼容性", tasks: tasks.slice(2, 4) }),
      );
      await send("给出两步计划");
      await expect(card.locator("input")).toHaveCount(2);
      await choose(1).press("Space");
      await btn("补充要求").click();
      await send("增加依赖检查");
      await expect(page.getByText(/计划更新未完成/)).toBeVisible();
      await expect(choose(1)).toBeChecked();
      if (await btn("回到底部").isVisible()) await btn("回到底部").click();
      await shot("13-无效计划保留原文");
      await send("改成两步兼容性验证");
      await expect(card).toContainText("仅验证下载兼容性");
      await expect(choose(1)).not.toBeChecked();
      await expect(page.getByLabel("历史计划", { exact: true }).locator("input")).toHaveCount(0);
      if (await btn("回到底部").isVisible()) await btn("回到底部").click();
      await shot("14-更新计划后重选");
      await resize(1440, 810);
      const count = requests.length;
      for (const theme of ["dark-plus", "light-plus", "hc-black", "hc-light"]) {
        await page.evaluate((t) => window.mindcode.settings.set("theme", t), theme);
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await switchTo("Plan");
        await expect(card).toContainText("仅验证下载兼容性");
        for (const width of [1440, 1024, 800]) {
          await resize(width, 760);
          await mode.press("Enter");
          await expect(page.getByRole("menuitemradio", { name: "Plan" })).toBeFocused();
          for (const option of await page.getByRole("menuitemradio").all())
            await expect(option).toBeInViewport({ ratio: 0.99 });
          if (width === 800 && theme === "hc-black") await shot("16-高对比深色菜单");
          await page.keyboard.press("Escape");
          await expect(mode).toBeFocused();
          if (width === 1024 && theme === "light-plus") {
            await choose(1).press("Space");
            await btn("交给 Agent").click();
            await expect(btn("发送选中任务")).toBeEnabled();
            await shot("15-浅色交接");
            await btn("取消交接").click();
          }
          if (width === 800 && theme === "hc-light") {
            await choose(2).press("Space");
            await btn("交给 Agent").click();
            await shot("17-高对比浅色交接");
            await btn("取消交接").click();
          }
        }
        await resize(1440, 810);
      }
      expect(requests).toHaveLength(count);
    });
  } finally {
    server.close();
    server.closeAllConnections();
    rmSync(root, { recursive: true, force: true });
  }
});
