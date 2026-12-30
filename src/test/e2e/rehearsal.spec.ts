import { test, expect } from "@playwright/test";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { inApp, seed, relay } from "./providerFixture";
import {
  expectBlockedApproval,
  expectBlockedPreview,
  hasIsolationRuntime,
  isolationFixture,
  observeTestStages,
  yes,
} from "./isolationFixture";

const scenario = hasIsolationRuntime
  ? "C4-A · 仅演练、取消、一次启动、审核预算和迟到回复"
  : "C4-A · 隔离环境不可用时不允许选择演练或获取授权";
test(scenario, async () => {
  test.setTimeout(150000);
  const root = mkdtempSync(join(tmpdir(), "mc-approval-"));
  const src =
    'import {test} from "node:test";\nimport assert from "node:assert/strict";\ntest("math",()=>assert.equal(2+3,5));';
  const file = join(root, "math.test.mjs");
  writeFileSync(file, src);
  const appFile = join(root, "sample.ts");
  const lines = (n: number): string =>
    ["export const count = " + n + ";", "// unit", "// math", "// sample", "// end", ""].join("\n");
  writeFileSync(appFile, lines(0));
  const { server, steps, requests, release } = isolationFixture();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    await inApp(async ({ app, page, btn, size, picker }) => {
      await page.evaluate((p) => localStorage.setItem("mindcode.workspace", p), root);
      await seed(page, [
        {
          ...relay,
          name: "本地模拟审核",
          baseUrl: "http://127.0.0.1:" + addr.port,
          models: [{ id: "claude-sonnet-5-6", enabled: true }],
        },
      ]);
      await size(1440);
      const shot = async (name: string): Promise<void> => {
        if (!process.env.MINDCODE_ISOLATION_SHOTS) return;
        await page.locator(".unified-messages").evaluate((el) => (el.scrollTop = el.scrollHeight));
        await page.waitForTimeout(350);
        await page.screenshot({
          path: join(process.env.MINDCODE_ISOLATION_SHOTS, name + ".png"),
          scale: "css",
        });
      };
      await page.getByTestId("tree-node-math.test.mjs").dblclick();
      await page.locator(".ai-mode-trigger").click();
      await page.getByRole("menuitemradio", { name: "Agent", exact: true }).click();
      const trigger = page.locator(".permission-trigger");
      const draft = page.locator(".ai-composer-input textarea");
      const allow = btn("运行隔离测试");
      const record = page.locator(".iso-record").last();
      const enable = async (): Promise<void> => {
        await trigger.waitFor();
        if ((await trigger.innerText()) === "由我确认") {
          await trigger.click();
          await page.getByRole("menu", { name: "Agent 权限" }).getByText("帮我批准").click();
          await btn("同意并启用").click();
        }
      };
      const attach = async (sim = true, first = false): Promise<void> => {
        await page.locator(".iso-trigger").click();
        await page.getByLabel("测试文件 · 项目相对路径").fill("math.test.mjs");
        await btn("核对测试范围").click();
        const opt = page.getByRole("checkbox", { name: /审核建议/ });
        await expect(opt).not.toBeChecked();
        await opt.check();
        const rehearsal = page.getByRole("radio", { name: /审批演练/ });
        if (sim) {
          await expect(rehearsal).not.toBeChecked();
          await rehearsal.check();
          if (first) await shot("19-选择演练");
        } else await expect(rehearsal).toHaveCount(0);
        await btn("用于下一条").click();
      };
      const prompt = "请在隔离副本里运行选定的数学测试一次，并解释结果。";
      const send = async (): Promise<void> => {
        await draft.fill(prompt);
        await draft.press("Enter");
      };
      const noTest = (): void => {
        expect(requests.at(-1)).not.toContain('"name":"isolated_test"');
      };
      const cancel = async (): Promise<void> => {
        await btn("取消").click();
        await trigger.waitFor();
      };
      await enable();
      if (!hasIsolationRuntime) {
        const stages = await observeTestStages(page);
        await page.locator(".iso-trigger").click();
        await page.getByLabel("测试文件 · 项目相对路径").fill("math.test.mjs");
        await btn("核对测试范围").click();
        await expectBlockedPreview(page);
        await expectBlockedApproval(page, root, "rehearsal");
        expect(requests).toHaveLength(0);
        expect(stages).toHaveLength(0);
        expect(readFileSync(file, "utf8")).toBe(src);
        expect(readFileSync(appFile, "utf8")).toBe(lines(0));
        return;
      }
      await attach(true, true);
      await btn("移除").click();
      expect(requests).toHaveLength(0);
      steps.push("请先选择测试。");
      await send();
      await page.getByText("请先选择测试。", { exact: true }).waitFor();
      await trigger.waitFor();
      noTest();
      // 只替换原生确认框的点击。审批、模型适配、渲染和虚拟机沿用应用路径。
      await app.evaluate(({ dialog }) => {
        let count = 0;
        Object.assign(dialog, {
          showMessageBox: async (
            _owner: unknown,
            opts: { message: string; detail: string; defaultId: number },
          ) => {
            if (
              !opts.message.includes("演练") ||
              !opts.detail.includes("math.test.mjs") ||
              opts.defaultId !== 0
            )
              throw Error("确认范围错误");
            return { response: count++ === 0 ? 0 : 1 };
          },
        });
      });
      await attach();
      await draft.fill(prompt);
      await shot("20-仅本条演练");
      await draft.press("Enter");
      await expect(page.getByText(/已取消演练/)).toBeVisible();
      await expect(draft).toHaveValue(prompt);
      await expect(page.locator(".iso-selected")).toHaveCount(0);
      expect(requests).toHaveLength(1);
      await shot("21-取消保留草稿");
      await attach();
      steps.push("tool", yes, "数学测试通过，副本已清理。");
      await draft.press("Enter");
      await expect(allow).toBeVisible({ timeout: 12000 });
      await expect(record).toContainText("演练通过，等待你点击启动");
      await expect(record).toContainText("尚未启动");
      await page.waitForTimeout(850);
      await shot("22-演练通过等待人工");
      expect(requests).toHaveLength(3);
      expect(requests[1]).toContain('"name":"isolated_test"');
      for (const tool of ["workspace_writeFile", "terminal_execute", "workspace_readFile"])
        expect(requests[1]).not.toContain('"name":"' + tool + '"');
      expect(requests[2]).not.toContain(root);
      expect(requests[2]).not.toContain("assert.equal");
      await expect(page.locator(".iso-summary")).toHaveCount(0);
      await allow.click();
      await expect(trigger).toBeVisible({ timeout: 20000 });
      await expect(record).toContainText("由你启动");
      await expect(record).toContainText("测试通过");
      expect(requests).toHaveLength(4);
      await shot("23-手动启动结果");
      const afterFirst = requests.length;
      await attach();
      steps.push("未调用工具。");
      await send();
      await expect(page.getByText("本条未申请隔离测试，演练已结束。")).toBeVisible();
      expect(requests).toHaveLength(afterFirst + 1);
      await expect(allow).toHaveCount(0);
      await attach();
      steps.push("tool", '{"decision":"deny","reason":"out_of_scope"}', "审核已拒绝，未运行。");
      await send();
      await expect(record).toContainText("不予放行", { timeout: 12000 });
      await trigger.waitFor();
      await expect(allow).toHaveCount(0);
      await shot("24-演练拒绝");
      await attach();
      steps.push("tool", "hold", "用户取消，未执行。");
      await send();
      await expect(record).toContainText("审核超时", { timeout: 23000 });
      release();
      await page.waitForTimeout(400);
      await expect(allow).toBeVisible();
      await expect(record).toContainText("转人工");
      await shot("25-超时等待人工");
      await cancel();
      steps.push("请重新选择测试。");
      await send();
      await page.getByText("请重新选择测试。", { exact: true }).waitFor();
      await trigger.waitFor();
      noTest();
      await enable();
      await attach();
      steps.push("tool", "hold");
      const before = requests.length;
      await send();
      await expect.poll(() => requests.length).toBe(before + 2);
      await btn("停止并收回").click();
      release();
      await expect(trigger).toHaveText("由我确认");
      await expect(allow).toHaveCount(0);
      steps.push("本条未选择测试。");
      await page.getByRole("article", { name: "AI 消息" }).last().hover();
      await page.getByRole("button", { name: "重新生成", exact: true }).last().click();
      await page.getByText("本条未选择测试。", { exact: true }).waitFor();
      await trigger.waitFor();
      noTest();
      expect(readFileSync(file, "utf8")).toBe(src);
      await page.getByTestId("tree-node-sample.ts").dblclick();
      await size(1024);
      if (!(await picker.isVisible())) await page.getByTestId("titlebar-toggle-ai").click();
      await enable();
      for (const n of [4, 5]) {
        await btn("未选文件 · 仍需确认").click();
        await page.getByRole("checkbox", { name: "sample.ts", exact: true }).check();
        await btn("确认范围").click();
        await attach(false);
        const base = requests.length;
        for (let i = 1; i <= n; i++)
          steps.push({ path: "sample.ts", content: lines(n === 4 ? i : 4 + i) }, yes);
        steps.push("tool");
        if (n === 4) steps.push(yes);
        steps.push("已取消测试。");
        await draft.fill("在示例文件 sample.ts 逐次更新 count，最后申请运行已选数学测试。");
        await draft.press("Enter");
        await expect(allow).toBeVisible({ timeout: 22000 });
        await expect(record).toContainText("本任务已审核 5 次");
        await expect(record).toContainText(n === 4 ? "建议运行" : "已达到本次审核上限");
        expect(requests.length - base).toBe(n + 1 + 5);
        await shot(n === 4 ? "26-第5次审核" : "27-上限转人工");
        await cancel();
      }
      expect(steps).toHaveLength(0);
      expect(readFileSync(appFile, "utf8")).toBe(lines(9));
      await enable();
      await attach();
      const previousCalls = requests.length;
      const chooseWrites = async (): Promise<void> => {
        await btn("未选文件 · 仍需确认").click();
        await page.getByRole("checkbox", { name: "sample.ts", exact: true }).check();
        await expect(page.getByText(/演练不能同时授权写入/)).toBeVisible();
      };
      await chooseWrites();
      await shot("30-演练与文件修改冲突");
      await btn("保留演练").click();
      await expect(page.locator(".iso-selected")).toContainText("仅本条演练");
      await chooseWrites();
      await btn("退出演练并确认范围").click();
      await expect(btn("本次已选 1 个文件")).toBeVisible();
      await expect(page.locator(".iso-selected")).toContainText("math.test.mjs");
      await expect(page.locator(".iso-selected")).not.toContainText("仅本条演练");
      await page.locator(".iso-trigger").click();
      await btn("核对测试范围").click();
      await expect(page.getByRole("checkbox", { name: /审核建议/ })).toBeChecked();
      await expect(page.getByText("已选文件修改，不能同时演练或自动运行。")).toBeVisible();
      expect(requests.length).toBe(previousCalls);
    });
  } finally {
    release();
    server.close();
    server.closeAllConnections();
    rmSync(root, { recursive: true, force: true });
  }
});
