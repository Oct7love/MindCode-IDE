import { test, expect, type Locator } from "@playwright/test";
import { mkdtempSync, rmSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { launchApp, closeApp } from "./helpers";

test("供应商编辑、重启保留选择、同名模型和停用后的草稿", async () => {
  const profile = mkdtempSync(join(tmpdir(), "mindcode-providers-"));
  const { app, page } = await launchApp(profile);
  try {
    page.setDefaultTimeout(5000);
    // 测试替身仅在隔离的 Electron 进程中生效。Linux CI 没有系统钥匙串。
    await app.evaluate(({ safeStorage }) => {
      Object.assign(safeStorage, {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => "test",
        encryptString: (s: string) => Buffer.from(Buffer.from(s).toString("base64")),
        decryptString: (b: Buffer) => Buffer.from(b.toString(), "base64").toString(),
      });
    });
    const win = await app.browserWindow(page);
    const size = async (width: number): Promise<void> => {
      await win.evaluate((w, n) => w.setContentSize(n, 740), width);
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
    };
    const btn = (name: string): Locator => page.getByRole("button", { name, exact: true });
    const picker = page.locator(".ai-model-trigger");
    const draft = page.locator(".ai-composer-input textarea");
    await size(1240);
    await expect(picker).toHaveText("添加供应商");
    await draft.fill("这是不会自动发送的草稿");
    await draft.press("Enter");
    await expect(draft).toHaveValue("这是不会自动发送的草稿");
    await picker.click();
    await page.locator("#provider-add").click();
    await page.getByLabel("API Key", { exact: true }).fill("test-key-1234");
    await btn("保存").click();
    await expect(page.locator(".provider-list")).toContainText("…1234");
    await expect(picker).toContainText("Claude Sonnet");
    await page.locator("#provider-add").click();
    await page.getByLabel("供应商类型").selectOption("relay");
    await page.getByLabel("名称", { exact: true }).fill("备用线路");
    await page.getByLabel("API 地址").fill("https://relay.example/v1/");
    await page.getByLabel("API Key", { exact: true }).fill("other-key-5678");
    await page.getByLabel("模型 ID", { exact: true }).fill("claude-sonnet-5-5");
    await btn("添加模型").click();
    await btn("保存").click();
    await expect(page.locator(".provider-list")).toContainText("备用线路");
    expect(readFileSync(join(profile, "providers", "providers.json"), "utf8")).not.toContain(
      "test-key-1234",
    );
    await picker.click();
    await page.getByRole("option", { name: /Sonnet.*备用线路/ }).click();
    await expect(picker).toContainText("备用线路");
    await page.reload();
    await expect(picker).toContainText("备用线路");
    await draft.fill("保留输入");
    await size(800);
    await page.getByTestId("titlebar-toggle-ai").click();
    await picker.click();
    await btn("管理供应商").click();
    await expect(draft).not.toBeVisible();
    await page.getByRole("switch", { name: "备用线路" }).click();
    await expect(page.getByRole("switch", { name: "备用线路" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await btn("返回对话").click();
    await expect(draft).toHaveValue("保留输入");
    await expect(picker).toHaveText("选择模型");
    await draft.press("Enter");
    await expect(draft).toHaveValue("保留输入");
    await expect(page.getByText(/原供应商已变更/)).toBeVisible();
  } finally {
    await closeApp(app);
    rmSync(profile, { recursive: true, force: true });
  }
});
