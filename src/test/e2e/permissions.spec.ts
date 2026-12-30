import { createServer } from "node:http";
import { once } from "node:events";
import { test, expect } from "@playwright/test";
import { existsSync, mkdirSync, writeFileSync, mkdtempSync, rmSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { inApp, seed, relay, png } from "./providerFixture";

test("权限管理 · 人工、授权、独立审核与停止", async () => {
  test.setTimeout(90000);
  const root = mkdtempSync(join(tmpdir(), "mindcode-approval-"));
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
  const action = { name: "workspace_writeFile", args: { path: "export.ts", content: written } };
  const yes = '{"decision":"approve","reason":"within_scope"}';
  const steps: (string | typeof action | { name: string; args: { command: string } })[] = [];
  let release: (() => void) | undefined;
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    requests.push(raw);
    let step = steps.shift() ?? "意外请求";
    if (step === "hold") {
      await new Promise<void>((done) => {
        release = done;
      });
      step = yes;
    }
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
        if (!process.env.MINDCODE_PERMISSION_SHOTS) return;
        await page.waitForTimeout(350);
        await page.locator(".unified-messages").evaluate((el) => (el.scrollTop = el.scrollHeight));
        await page.waitForTimeout(400);
        await page.screenshot({
          path: join(process.env.MINDCODE_PERMISSION_SHOTS, name + ".png"),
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
          name: "本地验证 · 开发组",
          baseUrl: "http://127.0.0.1:" + addr.port,
          models: [{ id: "claude-sonnet-5-6", enabled: true }],
        },
      ]);
      await resize(1440, 840);
      await page.getByTestId("tree-node-export.ts").dblclick();
      await switchTo("Agent");
      const trigger = page.locator(".permission-trigger");
      const menu = page.getByRole("menu", { name: "Agent 权限" });
      const check = page.getByRole("checkbox", { name: "export.ts" });
      const onlyFile = async (): Promise<void> => {
        await btn("未选文件 · 仍需确认").click();
        await check.check();
        await btn("确认范围").click();
      };
      await expect(trigger).toHaveText("由我确认");
      await draft.fill("请只修改 export.ts，让下载的 CSV 文件带 UTF-8 BOM。");
      await trigger.press("Enter");
      await expect(menu.getByRole("menuitemradio").last()).toBeDisabled();
      await shot("01-权限菜单");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await check.check();
      await shot("02-费用和范围");
      await btn("取消").click();
      await expect(trigger).toBeFocused();
      await expect(trigger).toHaveText("由我确认");
      await trigger.click();
      await menu.getByText("帮我批准").click();
      await check.check();
      await btn("同意并启用").click();
      await page.locator(".ai-composer-actions input[type=file]").setInputFiles({
        ...png,
        buffer: await page
          .locator(".monaco-editor .view-lines")
          .first()
          .screenshot({ scale: "css" }),
      });
      await shot("03-本次勾选");
      expect(requests).toHaveLength(0);
      steps.push(action, yes, "已为下载文件添加 UTF-8 BOM，原有换行符不变。");
      await draft.press("Enter");
      await expect(btn("还原 export.ts")).toBeEnabled();
      await expect(page.locator('[data-state="approved"]')).toBeVisible();
      await expect(trigger).toBeEnabled();
      expect(readFileSync(file, "utf8")).toBe(written);
      await expect(page.locator(".monaco-editor .view-lines").first()).toContainText("FEFF");
      expect(requests).toHaveLength(3);
      expect(requests[1]).not.toMatch(/base64|downloadCSV|workspace_writeFile|type Row/);
      const review = JSON.parse(requests[1]);
      expect(review.tools).toBeUndefined();
      expect(review.model).toEqual(JSON.parse(requests[0]).model);
      expect(review.messages).toHaveLength(1);
      expect(requests[1]).toContain("export.ts");
      await shot("04-通过与还原");
      await btn("还原 export.ts").click();
      await expect.poll(() => readFileSync(file, "utf8")).toBe(original);
      steps.push(action, "已取消写入。");
      await send("再试一次，本次让我手动核对。");
      await expect(btn("写入文件")).toBeEnabled();
      await expect(page.getByText("文件不在本次勾选范围内")).toBeVisible();
      await shot("05-范围外转人工");
      await btn("取消").click();
      await expect(trigger).toBeEnabled();
      expect(requests).toHaveLength(5);
      await onlyFile();
      steps.push(action, '{"decision":"deny","reason":"out_of_scope"}', "未修改文件。");
      await send("只检查换行，不要改动下载内容。");
      await expect(page.locator('[data-state="denied"]')).toBeVisible();
      await expect(trigger).toBeEnabled();
      expect(readFileSync(file, "utf8")).toBe(original);
      await shot("06-审核拒绝");
      await onlyFile();
      steps.push(action, '{"decision":"ask","reason":"uncertain"}', "操作已取消。");
      await send("请调整导出。");
      await expect(btn("写入文件")).toBeEnabled();
      await expect(page.getByText("依据不足，需人工判断")).toBeVisible();
      await shot("07-依据不足");
      await btn("取消").click();
      await expect(trigger).toBeEnabled();
      await onlyFile();
      steps.push(action, "hold");
      await send("为下载文件增加 BOM。");
      await expect.poll(() => !!release).toBe(true);
      await expect(page.getByText("等待自动审核")).toBeVisible();
      await shot("08-等待和收回");
      await btn("停止并收回").click();
      release?.();
      await expect(trigger).toHaveText("由我确认");
      await expect(page.getByText("审核已取消")).toBeVisible();
      await shot("09-取消审核");
      expect(requests).toHaveLength(13);
      expect(readFileSync(file, "utf8")).toBe(original);
      await trigger.click();
      await menu.getByText("帮我批准").click();
      await check.check();
      await btn("同意并启用").click();
      steps.push(
        { name: "terminal_execute", args: { command: "git --version" } },
        "已读取 Git 版本。",
      );
      await send("检查 Git 版本，不修改项目。");
      await expect(btn("运行命令")).toBeEnabled();
      expect(requests).toHaveLength(14);
      await shot("14-命令人工审批");
      // 无截图时也要等确认卡的 600ms 防误触期结束。
      await page.waitForTimeout(650);
      await btn("运行命令").click();
      await expect(trigger).toBeEnabled();
      expect(requests.at(-1)).toMatch(/git version [0-9]/);
      await expect(page.getByText(/退出码 0 ·/)).toBeVisible();
      if (process.platform !== "win32") {
        const ready = join(project, "ready.txt");
        writeFileSync(
          join(project, "task.cjs"),
          "require('fs').writeFileSync('ready.txt',String(process.pid)); setInterval(()=>{},500)",
        );
        steps.push({ name: "terminal_execute", args: { command: "node task.cjs" } });
        await send("运行本地测试任务，等待我手动停止。");
        await expect(page.getByText(/本机程序.*node/)).toBeVisible();
        await expect(page.getByText(/参数.*task.cjs/)).toBeVisible();
        expect(existsSync(ready)).toBe(false);
        await page.waitForTimeout(680);
        await btn("运行命令").click();
        await expect.poll(() => existsSync(ready)).toBe(true);
        await btn("停止并收回").click();
        await expect(page.getByText(/受管进程组已停止/)).toBeVisible();
        const pid = Number(readFileSync(ready, "utf8"));
        expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
        expect(requests).toHaveLength(16);
        await shot("17-本机命令停止");
      }
      // A late approval after the deadline must never execute.
      if (process.platform === "win32") await onlyFile();
      else {
        await expect(trigger).toHaveText("由我确认");
        await trigger.click();
        await menu.getByText("帮我批准").click();
        await check.check();
        await btn("同意并启用").click();
      }
      steps.push(action, "hold", "已放弃写入。");
      await send("再试一次调整下载编码。");
      await expect(page.getByText("审核超时，未执行")).toBeVisible({ timeout: 21000 });
      await expect(btn("写入文件")).toBeEnabled();
      release?.();
      await shot("15-审核超时");
      await btn("取消").click();
      await expect(trigger).toBeEnabled();
      expect(readFileSync(file, "utf8")).toBe(original);
      await switchTo("Plan");
      steps.push(
        JSON.stringify({
          title: "调整下载编码",
          goal: "导出中文兼容",
          tasks: [
            { id: "1", label: "调整编码", files: ["export.ts"], acceptance: "带 BOM" },
            { id: "2", label: "添加测试", files: ["sample.test.ts"], acceptance: "样例通过" },
          ],
        }),
      );
      await send("给出两步计划");
      await page.getByLabel(/选择任务 1 /).check();
      await draft.fill("请保留这条未发送的草稿");
      await btn("交给 Agent").click();
      await expect(trigger).toHaveText("由我确认");
      await trigger.click();
      await menu.getByText("帮我批准").click();
      await expect(page.getByRole("dialog", { name: "本次审核范围" })).not.toContainText(
        "sample.test.ts",
      );
      await check.check();
      await btn("同意并启用").click();
      await expect(page.getByLabel("交接预览")).toContainText("本次权限 · 帮我批准 · export.ts");
      await shot("16-交接范围和草稿");
      await btn("取消交接").click();
      await expect(draft).toHaveValue("请保留这条未发送的草稿");
      await switchTo("Agent");
      await expect(trigger).toHaveText("由我确认");
      expect(requests).toHaveLength(process.platform === "win32" ? 19 : 20);
      for (const [i, theme] of ["dark-plus", "light-plus", "hc-black", "hc-light"].entries()) {
        await page.evaluate((t) => window.mindcode.settings.set("theme", t), theme);
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await switchTo("Agent");
        await expect(trigger).toHaveText("由我确认");
        await draft.fill("确认导出路径后，再调整编码。");
        for (const width of [1440, 1024, 800]) {
          await resize(width, 760);
          await trigger.press("Enter");
          for (const option of await menu.getByRole("menuitemradio").all())
            await expect(option).toBeInViewport({ ratio: 0.99 });
          await expect(menu).toBeVisible();
          if (width === [800, 1024, 800, 1440][i]) await shot(10 + i + "-" + theme + "-" + width);
          await page.keyboard.press("Escape");
          await expect(trigger).toBeFocused();
        }
        await resize(1440);
      }
      expect(requests).toHaveLength(process.platform === "win32" ? 19 : 20);
    });
  } finally {
    release?.();
    server.close();
    server.closeAllConnections();
    rmSync(root, { recursive: true, force: true });
  }
});
