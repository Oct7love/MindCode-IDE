import { expect, type Locator, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchApp, closeApp } from "./helpers";
import { initialProvider, type ProviderDraft } from "../../shared/models/providers";
export const png = {
  name: "demo.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  ),
};

interface Setup {
  app: ElectronApplication;
  page: Page;
  profile: string;
  size: (width: number) => Promise<void>;
  btn: (name: string) => Locator;
  picker: Locator;
}
export async function inApp(run: (setup: Setup) => Promise<void>): Promise<void> {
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
    await run({ app, page, profile, size, btn, picker });
  } finally {
    await closeApp(app);
    rmSync(profile, { recursive: true, force: true });
  }
}
export async function seed(page: Page, drafts: ProviderDraft[]): Promise<void> {
  await expect(page.locator(".ai-model-trigger")).toHaveText("添加供应商");
  for (const d of drafts) {
    const saved = await page.evaluate(
      async (draft) => (await window.mindcode.providers.save(draft)).success,
      d,
    );
    expect(saved).toBe(true);
  }
  await page.reload();
}
export const primary = { ...initialProvider("anthropic"), apiKey: "dummy-1234" };
export const relay: ProviderDraft = {
  ...primary,
  kind: "relay",
  baseUrl: "https://relay.example/api",
  name: "工作中转站",
  apiKey: "example-5678",
  models: primary.models.slice(1, 3),
};
export const openai: ProviderDraft = { ...initialProvider("openai"), apiKey: "dummy-7890" };
