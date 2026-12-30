import { test, expect } from "@playwright/test";
import {
  expectBlockedApproval,
  expectBlockedPreview,
  hasIsolationRuntime,
  isolationFixture,
  observeTestStages,
} from "./isolationFixture";
import { once } from "node:events";
import { join } from "node:path";
import { existsSync, mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { inApp, seed, relay } from "./providerFixture";

const scenario = hasIsolationRuntime
  ? "C3 · 只读副本、单次确认、审核建议和停止"
  : "C3 · 隔离环境不可用时阻止直接运行和工具申请";
test(scenario, async () => {
  test.setTimeout(150000);
  const root = mkdtempSync(join(tmpdir(), "mc-c3-ui-"));
  const input = join(root, "math.test.mjs");
  const body = [
    'import { test } from "node:test";',
    'import assert from "node:assert/strict";',
    'import fs from "node:fs";',
    "",
    'test("只读项目副本", () => {',
    '  assert.deepEqual(fs.readdirSync("."), ["math.test.mjs"]);',
    '  assert.throws(() => fs.writeFileSync("result", "1"));',
    "});",
    'test("离线计算", () => {',
    '  console.log("untrusted-output-4242");',
    "  assert.equal(2 + 3, 5);",
    "});",
  ].join("\n");
  writeFileSync(input, body);
  writeFileSync(join(root, "notes.txt"), "host-only-4417");
  writeFileSync(
    join(root, "wait.test.mjs"),
    'import {test} from "node:test"; test("hold",async()=>new Promise(done=>setTimeout(done,45000)))',
  );
  writeFileSync(
    join(root, "round.test.ts"),
    'import {it,expect} from "vitest";it("round",()=>expect(1).toBe(2))',
  );
  const { server, requests, steps } = isolationFixture();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    await inApp(async ({ page, btn, size, picker }) => {
      const shot = async (name: string): Promise<void> => {
        if (!process.env.MINDCODE_ISOLATION_SHOTS) return;
        await page.locator(".unified-messages").evaluate((el) => (el.scrollTop = el.scrollHeight));
        if (!name.startsWith("12-")) await page.waitForTimeout(300);
        await page.screenshot({
          path: join(process.env.MINDCODE_ISOLATION_SHOTS, name + ".png"),
          scale: "css",
        });
      };
      await page.evaluate((p) => localStorage.setItem("mindcode.workspace", p), root);
      await seed(page, [
        {
          ...relay,
          name: "本地模拟审核",
          baseUrl: "http://127.0.0.1:" + addr.port,
          models: [{ id: "claude-sonnet-5-6", enabled: true }],
        },
      ]);
      const switchMode = async (name: string): Promise<void> => {
        await page.locator(".ai-mode-trigger").click();
        await page.getByRole("menuitemradio", { name, exact: true }).click();
      };
      const preview = async (name: string): Promise<void> => {
        await page.locator(".iso-trigger").click();
        await page.getByLabel("测试文件 · 项目相对路径").fill(name);
        await btn("核对测试范围").click();
      };
      await size(1440);
      await page.getByTestId("tree-node-math.test.mjs").dblclick();
      await switchMode("Agent");
      await shot("01-Agent入口");
      if (!hasIsolationRuntime) {
        const stages = await observeTestStages(page);
        await preview("math.test.mjs");
        await expectBlockedPreview(page);
        await expectBlockedApproval(page, root, "manual");
        expect(requests).toHaveLength(0);
        expect(stages).toHaveLength(0);
        expect(readFileSync(input, "utf8")).toBe(body);
        expect(existsSync(join(root, "result"))).toBe(false);
        return;
      }
      await preview("math.test.mjs");
      await expect(btn("直接运行一次")).toBeVisible();
      await shot("02-人工范围");
      await btn("直接运行一次").click();
      await expect(page.getByText("测试通过", { exact: true })).toBeVisible({ timeout: 15000 });
      expect(readFileSync(input, "utf8")).toBe(body);
      expect(existsSync(join(root, "result"))).toBe(false);
      await shot("03-离线通过");
      await btn("完成").click();
      expect(requests).toHaveLength(0);
      const trigger = page.locator(".permission-trigger");
      await trigger.click();
      await page.getByText("帮我批准", { exact: true }).click();
      await btn("同意并启用").click();
      const attach = async (): Promise<void> => {
        await preview("math.test.mjs");
        const opt = page.getByRole("checkbox", { name: /审核建议/ });
        await expect(opt).not.toBeChecked();
        await opt.check();
        await expect(btn("直接运行一次")).toHaveCount(0);
        await expect(page.getByText(/直接运行仅/)).toHaveCount(0);
        await expect(page.getByRole("radio", { name: /审批演练/ })).not.toBeChecked();
        if (!requests.length) await shot("04-建议授权");
        await btn("用于下一条").click();
      };
      const draft = page.locator(".ai-composer-input textarea");
      await attach();
      await draft.fill("请在隔离副本中运行我选择的数学测试。");
      await shot("05-单次选择");
      expect(requests).toHaveLength(0);
      steps.push(
        "tool",
        '{"decision":"approve","reason":"within_scope"}',
        "2 项测试通过，未修改项目。",
      );
      await draft.press("Enter");
      await expect(btn("运行隔离测试")).toBeVisible({ timeout: 10000 });
      await expect(page.getByText(/建议运行/).first()).toBeVisible();
      await page.waitForTimeout(680);
      await shot("06-建议通过等待点击");
      expect(requests).toHaveLength(2);
      expect(requests[1]).not.toContain("untrusted-output-4242");
      expect(requests[1]).not.toContain(root);
      expect(requests[1]).toContain("math.test.mjs");
      expect(requests[0]).not.toContain('"name":"terminal_execute"');
      await btn("运行隔离测试").click();
      await expect(page.getByText("测试通过", { exact: true })).toBeVisible({ timeout: 15000 });
      await expect(trigger).toBeVisible();
      await shot("07-对话结果");
      expect(requests).toHaveLength(3);
      expect(requests[2]).toContain("passed");
      expect(requests[2]).not.toContain("host-only-4417");
      expect(requests[2]).not.toContain("untrusted-output-4242");
      await attach();
      steps.push("tool", '{"decision":"deny","reason":"out_of_scope"}', "审核拒绝，测试未执行。");
      await draft.fill("核对当前任务是否适合运行测试。");
      await draft.press("Enter");
      await expect(page.getByText(/审核拒绝 · 未启动/)).toBeVisible({ timeout: 10000 });
      await expect(btn("运行隔离测试")).toHaveCount(0);
      await expect(trigger).toBeVisible();
      await shot("08-拒绝");
      await attach();
      steps.push("tool", "invalid verdict", "本次已取消。");
      await draft.fill("运行本次测试。");
      await draft.press("Enter");
      await expect(page.getByText(/审核格式不符合/)).toBeVisible({ timeout: 10000 });
      await shot("09-需人工判断");
      await btn("取消").click();
      await expect(trigger).toBeVisible();
      expect(requests).toHaveLength(9);
      await switchMode("Ask");
      await expect(page.locator(".iso-trigger")).toHaveCount(0);
      await switchMode("Plan");
      await expect(page.locator(".iso-trigger")).toHaveCount(0);
      await switchMode("Debug");
      await page.locator(".iso-trigger").click();
      const pathField = page.getByLabel("测试文件 · 项目相对路径");
      await pathField.fill("../bad.test.ts");
      await expect(pathField).toHaveAttribute("aria-invalid", "true");
      await expect(btn("核对测试范围")).toBeDisabled();
      await pathField.press("Enter");
      await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
      await shot("10-范围拦截");
      await pathField.fill("math.test.mjs");
      await expect(pathField).toHaveAttribute("aria-invalid", "false");
      await expect(btn("核对测试范围")).toBeEnabled();
      await pathField.fill("missing.test.mjs");
      await pathField.press("Enter");
      await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
      await expect(btn("核对测试范围")).toBeEnabled();
      writeFileSync(join(root, "missing.test.mjs"), body);
      await btn("核对测试范围").click();
      await expect(btn("直接运行一次")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator(".iso-trigger")).toBeFocused();
      await size(800);
      if (!(await picker.isVisible())) await page.getByTestId("titlebar-toggle-ai").click();
      await preview("wait.test.mjs");
      await btn("直接运行一次").click();
      await expect(
        page.getByRole("dialog").getByText("正在运行隔离测试…", { exact: true }),
      ).toBeVisible({ timeout: 10000 });
      await page.waitForTimeout(1200);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(btn("停止测试")).toBeFocused();
      await page.keyboard.press("Escape");
      await page.mouse.click(12, 80);
      await expect(page.getByRole("dialog")).toBeVisible();
      await shot("11-窄窗运行中");
      await btn("停止测试").click();
      await expect(btn("正在停止…")).toBeDisabled();
      await shot("11b-鼠标停止");
      await page.keyboard.press("Tab");
      await expect(page.getByRole("dialog").getByRole("status")).toBeFocused();
      await shot("12-正在停止");
      await page.keyboard.press("Escape");
      await page.mouse.click(12, 80);
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByText("测试已停止", { exact: true })).toBeVisible({ timeout: 12000 });
      await expect(btn("完成")).toBeFocused();
      await shot("13-清理完成");
      await btn("完成").click();
      await expect(page.locator(".iso-trigger")).toBeFocused();
      for (const [i, theme] of ["light-plus", "hc-black", "hc-light"].entries()) {
        await size(i === 0 ? 1024 : 1440);
        await page.evaluate((t) => window.mindcode.settings.set("theme", t), theme);
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(picker).toBeVisible();
        await switchMode("Debug");
        await preview("round.test.ts");
        await btn("直接运行一次").click();
        await expect(page.getByText("测试失败", { exact: true })).toBeVisible({ timeout: 15000 });
        await expect(page.getByText(/未保存原始日志/)).toBeVisible();
        await shot(14 + i + "-" + theme);
        if (i === 0) {
          await btn("打开测试文件").click();
          await expect(page.getByTestId("editor-tab-round.test.ts")).toBeVisible();
        } else await btn("完成").click();
      }
      writeFileSync(join(root, "empty.test.mjs"), "// empty");
      await preview("empty.test.mjs");
      await btn("直接运行一次").click();
      await expect(page.getByText("未收集到用例", { exact: true })).toBeVisible({ timeout: 15000 });
      await shot("17-空测试");
      await btn("完成").click();
      await preview("math.test.mjs");
      await btn("直接运行一次").click();
      await expect(
        page.getByRole("dialog").getByText("正在运行隔离测试…", { exact: true }),
      ).toBeVisible({ timeout: 10000 });
      writeFileSync(input, body + "\n// updated");
      await expect(page.getByText("结果已失效（对应旧版本）", { exact: true })).toBeVisible({
        timeout: 15000,
      });
      expect(readFileSync(input, "utf8")).toBe(body + "\n// updated");
      await expect(page.getByText(/旧版本 · 2 项/)).toBeVisible();
      await shot("18-旧版本");
      await btn("重新选择").click();
      await expect(pathField).toHaveValue("math.test.mjs");
      await expect(pathField).toBeFocused();
      await expect(btn("直接运行一次")).toHaveCount(0);
      await page.keyboard.press("Escape");
      expect(requests).toHaveLength(9);
    });
  } finally {
    server.close();
    server.closeAllConnections();
    rmSync(root, { recursive: true, force: true });
  }
});
