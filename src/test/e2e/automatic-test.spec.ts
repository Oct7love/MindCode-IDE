import { test, expect } from "@playwright/test";
import { once } from "node:events";
import { existsSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inApp, seed, relay } from "./providerFixture";
import {
  expectBlockedApproval,
  hasIsolationRuntime,
  hasTrialRegistration,
  isolationFixture,
  observeTestStages,
  unavailableReason,
  yes,
} from "./isolationFixture";

const canRunTrial = hasIsolationRuntime && hasTrialRegistration;
const scenario = canRunTrial
  ? "C4-B · 单条自动授权、拒绝、转人工、停止和关闭"
  : hasTrialRegistration
    ? "C4-B · 缺少隔离组件时阻止开启试用和自动授权"
    : "C4-B · 未登记环境禁用试用开关并拒绝自动授权";
test(scenario, async () => {
  test.setTimeout(160000);
  const root = mkdtempSync(join(tmpdir(), "mc-trial-"));
  const file = join(root, "math.test.mjs");
  const original =
    'import {test} from "node:test";\nimport assert from "node:assert/strict";\ntest("math",()=>assert.equal(2+3,5));';
  writeFileSync(file, original);
  writeFileSync(
    join(root, "wait.test.mjs"),
    'import {test} from "node:test";test("wait",async()=>new Promise(r=>setTimeout(r,45000)));',
  );
  const { server, requests, steps, release } = isolationFixture();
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
        await page.locator(".unified-messages").evaluate((e) => (e.scrollTop = e.scrollHeight));
        await page.waitForTimeout(230);
        await page.screenshot({
          path: join(process.env.MINDCODE_ISOLATION_SHOTS, name + ".png"),
          scale: "css",
        });
      };
      await page.getByTestId("tree-node-math.test.mjs").dblclick();
      await page.getByTestId("activity-settings").click();
      await btn("AI 权限").click();
      const toggle = page.getByRole("switch", { name: "隔离测试自动运行" });
      const stages = await observeTestStages(page);
      if (hasTrialRegistration) {
        await expect(toggle).toBeEnabled();
        await expect(toggle).not.toBeChecked();
        await shot("31-试用关闭");
        await toggle.click();
        if (hasIsolationRuntime) {
          await expect(toggle).toBeChecked();
          await shot("32-试用开启");
        } else {
          await expect(page.locator(".iso-trial .settings-item-desc")).toHaveText(
            unavailableReason,
          );
        }
      } else {
        await expect(page.locator(".iso-trial .settings-item-desc")).toHaveText(
          "仅限已登记的 Apple Silicon Mac 开发环境。",
        );
        await expect(toggle).toBeDisabled();
      }
      if (!canRunTrial) {
        const blocked = await page.evaluate(() =>
          window.mindcode.agentApproval({ kind: "trial", action: "enable" }),
        );
        expect(blocked).toMatchObject({
          success: false,
          error: hasTrialRegistration ? unavailableReason : "本机未开放试用",
          trial: { enabled: false, available: hasTrialRegistration },
        });
        await expect(toggle).not.toBeChecked();
      }
      await page.locator(".ai-mode-trigger").click();
      await page.getByRole("menuitemradio", { name: "Agent", exact: true }).click();
      const trigger = page.locator(".permission-trigger");
      const enable = async (): Promise<void> => {
        await trigger.waitFor();
        if ((await trigger.innerText()) === "由我确认") {
          await trigger.click();
          await page.getByRole("menu", { name: "Agent 权限" }).getByText("帮我批准").click();
          await btn("同意并启用").click();
        }
      };
      await enable();
      const auto = page.getByRole("radio", { name: /审核通过后自动运行一次/ });
      if (!canRunTrial) {
        if (hasIsolationRuntime) {
          await page.locator(".iso-trigger").click();
          await page.getByLabel("测试文件 · 项目相对路径").fill("math.test.mjs");
          await btn("核对测试范围").click();
          await page.getByRole("checkbox", { name: /审核建议/ }).check();
          await expect(page.getByRole("radio", { name: /仅给建议/ })).toBeChecked();
          await expect(page.getByRole("radio", { name: /审批演练/ })).toBeEnabled();
          await expect(auto).toHaveCount(0);
          await page.keyboard.press("Escape");
        }
        await expectBlockedApproval(page, root, "automatic");
        expect(requests).toHaveLength(0);
        expect(stages).toHaveLength(0);
        expect(existsSync(resolve("out/local-isolation-trial/active"))).toBe(false);
        expect(readFileSync(file, "utf8")).toBe(original);
        return;
      }
      const attach = async (name = "math.test.mjs", first = false): Promise<void> => {
        await page.locator(".iso-trigger").click();
        await page.getByLabel("测试文件 · 项目相对路径").fill(name);
        await btn("核对测试范围").click();
        await page.getByRole("checkbox", { name: /审核建议/ }).check();
        await expect(auto).not.toBeChecked();
        const advice = page.getByRole("radio", { name: /仅给建议/ });
        await expect(advice).toBeChecked();
        if (first) {
          await advice.focus();
          await page.keyboard.press("ArrowDown");
          await expect(page.getByRole("radio", { name: /审批演练/ })).toBeChecked();
          await page.keyboard.press("ArrowDown");
          await expect(auto).toBeFocused();
          await expect(auto).toBeChecked();
          if (await page.evaluate(() => matchMedia("(forced-colors: none)").matches)) {
            await expect(advice).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
            await expect(auto).toHaveCSS("background-clip", "content-box");
          }
        } else await auto.check();
        await expect(page.getByRole("radio", { name: /审批演练/ })).not.toBeChecked();
        if (first) await shot("33-授权范围");
        await btn("用于下一条").click();
        await expect(page.locator(".iso-selected")).toContainText("本条自动 1 次");
      };
      await app.evaluate(({ dialog }) => {
        let calls = 0;
        Object.assign(dialog, {
          showMessageBox: async (
            _owner: unknown,
            opts: {
              message: string;
              detail: string;
              buttons: string[];
              defaultId: number;
              cancelId: number;
            },
          ) => {
            if (
              !opts.message.includes("自动运行一次") ||
              opts.defaultId !== 0 ||
              opts.cancelId !== 0 ||
              opts.buttons[1] !== "授权一次并发送" ||
              !opts.detail.includes("本地模拟审核") ||
              !opts.detail.includes("5 分钟") ||
              !opts.detail.includes("可能额外计费") ||
              !opts.detail.includes(".test.mjs")
            )
              throw Error("确认内容不完整");
            return { response: calls++ === 0 ? 0 : 1 };
          },
        });
      });
      const draft = page.locator(".ai-composer-input textarea");
      const text = "请运行所选的数学测试一次，并解释结果。";
      const send = async (prompt = text): Promise<void> => {
        await draft.fill(prompt);
        await draft.press("Enter");
      };
      const allow = btn("运行隔离测试");
      const record = page.locator(".iso-record").last();
      await attach(undefined, true);
      await draft.fill(text);
      await shot("34-本条自动一次");
      await draft.press("Enter");
      await expect(page.getByText(/已取消自动运行/)).toBeVisible();
      expect(requests).toHaveLength(0);
      await expect(draft).toHaveValue(text);
      await expect(page.locator(".iso-selected")).toHaveCount(0);
      await shot("35-取消授权");
      await attach();
      steps.push("tool", yes, "1 项通过，副本已清理。");
      await draft.press("Enter");
      await expect(record).toContainText("正在运行隔离测试", { timeout: 15000 });
      await expect(allow).toHaveCount(0);
      await shot("36-自动启动");
      await expect(record).toContainText("本条已自动运行一次", { timeout: 20000 });
      await trigger.waitFor();
      await shot("37-自动结果");
      expect(stages).toEqual(["running", "cleaning"]);
      expect(requests).toHaveLength(3);
      expect(JSON.parse(requests[0]).tools.map((t: { name: string }) => t.name)).toEqual([
        "isolated_test",
      ]);
      expect(requests[1]).not.toContain(root);
      expect(requests[1]).not.toContain("assert.equal");
      expect(requests[2]).toContain("stale 为输入版本是否已变化");
      await expect(page.locator(".iso-selected")).toHaveCount(0);
      await attach();
      steps.push("tool", '{"decision":"deny","reason":"out_of_scope"}', "未运行。");
      await send();
      await expect(record).toContainText("自动申请被拒绝", { timeout: 10000 });
      await trigger.waitFor();
      await expect(allow).toHaveCount(0);
      await shot("38-自动拒绝");
      await attach();
      steps.push("tool", "invalid", "没有运行。");
      await send();
      await expect(allow).toBeVisible({ timeout: 12000 });
      await expect(record).toContainText("转人工");
      await shot("39-无有效结论");
      await btn("取消").click();
      await trigger.waitFor();
      await attach();
      steps.push("本条未申请测试。");
      await send();
      await expect(page.getByText("本条未申请隔离测试，自动授权已结束。")).toBeVisible();
      await trigger.waitFor();
      await shot("40-未申请自动结束");
      expect(stages).toHaveLength(2);
      await attach();
      steps.push("tool", "hold", "文件已变化，未启动。");
      const before = requests.length;
      await send();
      await expect.poll(() => requests.length).toBe(before + 2);
      writeFileSync(file, original + "\n// edited");
      release();
      await expect(record).toContainText("输入已变化");
      await trigger.waitFor();
      await shot("41-审核中变化");
      expect(stages).toHaveLength(2);
      writeFileSync(file, original);
      await attach();
      steps.push("tool", "hold");
      const checkpoint = requests.length;
      await send();
      await expect.poll(() => requests.length).toBe(checkpoint + 2);
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      release();
      await trigger.waitFor();
      await page.waitForTimeout(450);
      await shot("42-关闭试用收回");
      expect(stages).toHaveLength(2);
      expect(requests).toHaveLength(checkpoint + 2);
      await toggle.click();
      await expect(toggle).toBeChecked();
      await size(800);
      if (!(await picker.isVisible())) await page.getByTestId("titlebar-toggle-ai").click();
      await enable();
      await attach("wait.test.mjs");
      steps.push("tool", yes);
      await send("请在隔离环境运行选中的等待测试一次。");
      await expect(record).toContainText("正在运行隔离测试", { timeout: 12000 });
      await shot("43-窄窗自动运行");
      await btn("停止并收回").click();
      const notice = page.locator(".message-interrupted").last();
      await expect(notice).toContainText("已停止后续对话，等待测试副本清理完成");
      await shot("44-窄窗停止中");
      await expect(record).toContainText("副本已清理", { timeout: 17000 });
      await expect(record).toContainText("测试已停止");
      await expect(notice).toHaveText("已停止后续对话。");
      await shot("45-停止结果");
      expect(stages).toEqual(["running", "cleaning", "running", "cleaning"]);
      expect(existsSync(resolve("out/local-isolation-trial/active"))).toBe(false);
      expect(readFileSync(file, "utf8")).toBe(original);
      expect(steps).toHaveLength(0);
    });
  } finally {
    release();
    server.close();
    server.closeAllConnections();
    rmSync(root, { recursive: true, force: true });
  }
});
