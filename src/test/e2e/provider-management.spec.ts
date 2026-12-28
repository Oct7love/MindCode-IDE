import { test, expect, type Locator, type Page } from "@playwright/test";
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { launchApp, closeApp } from "./helpers";

import { initialProvider, type ProviderDraft } from "../../shared/models/providers";

interface Setup {
  page: Page;
  profile: string;
  size: (width: number) => Promise<void>;
  btn: (name: string) => Locator;
  picker: Locator;
}
async function inApp(run: (setup: Setup) => Promise<void>): Promise<void> {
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
    await run({ page, profile, size, btn, picker });
  } finally {
    await closeApp(app);
    rmSync(profile, { recursive: true, force: true });
  }
}
test("供应商编辑、重启保留选择、同名模型和停用后的草稿", async () =>
  inApp(async ({ page, profile, size, btn, picker }) => {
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
    await page.getByLabel("模型 ID", { exact: true }).fill("claude-sonnet-5-6");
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
    await expect(page.getByText(/原供应商已停用或移除/)).toBeVisible();
  }));

async function seed(page: Page, drafts: ProviderDraft[]): Promise<void> {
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
const primary = { ...initialProvider("anthropic"), apiKey: "dummy-1234" };
const relay: ProviderDraft = {
  ...primary,
  kind: "relay",
  baseUrl: "https://relay.example/api",
  name: "工作中转站",
  apiKey: "example-5678",
  models: primary.models.slice(1, 3),
};
const openai: ProviderDraft = { ...initialProvider("openai"), apiKey: "dummy-7890" };

test("窄窗往返保留焦点，改地址和格式清空密钥，取消不改变原配置", async () =>
  inApp(async ({ page, profile, size, btn, picker }) => {
    await size(1240);
    await seed(page, [relay]);
    const draft = page.locator(".ai-composer-input textarea");
    await draft.fill("保留草稿和输入焦点");
    await size(800);
    await page.getByTestId("titlebar-toggle-ai").click();
    await picker.click();
    await btn("管理供应商").click();
    await btn("编辑").click();
    const folder = join(profile, "providers");
    const files = (): string[] =>
      readdirSync(folder)
        .sort()
        .map((f) => readFileSync(join(folder, f), "base64"));
    const original = files();
    const url = page.getByLabel("API 地址");
    const key = page.getByLabel("API Key", { exact: true });
    await key.fill("new-input-4567");
    await url.fill("http://relay.example.com");
    await url.blur();
    await expect(url).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#provider-address-help")).toContainText("必须使用 HTTPS");
    await expect(key).toHaveValue("");
    await key.fill("replacement-9999");
    for (const name of ["保存", "测试模型列表", "获取模型列表"])
      await expect(btn(name)).toBeDisabled();
    await url.fill("https://changed.example/v1");
    await expect(key).toHaveValue("");
    await expect(btn("保存")).toBeDisabled();
    await key.fill("temporary-0000");
    await expect(btn("保存")).toBeEnabled();
    await page.getByLabel("接口格式").selectOption("openai");
    await expect(key).toHaveValue("");
    await expect(btn("保存")).toBeDisabled();
    page.once("dialog", (dialog) => dialog.accept());
    await btn("取消").click();
    await expect(page.locator(".provider-list")).toContainText("…5678");
    expect(files()).toEqual(original);
    await btn("编辑").click();
    await expect(url).toHaveValue(relay.baseUrl);
    await expect(page.getByLabel("接口格式")).toHaveValue("anthropic");
    await page.getByLabel("名称", { exact: true }).fill("团队中转站");
    await btn("保存").click();
    await btn("返回对话").click();
    await expect(picker).toContainText("Claude Sonnet");
    await expect(picker).toHaveAttribute("title", /团队中转站/);
    await expect(draft).toHaveValue("保留草稿和输入焦点");
    await expect(draft).toBeFocused();
  }));

test("四种模式分别记忆来源，Agent 过滤不支持工具的中转模型，长列表可滚动到底", async () =>
  inApp(async ({ page, size, picker }) => {
    await size(1240);
    await seed(page, [
      primary,
      { ...primary, name: "Anthropic 官方 · 公司" },
      openai,
      { ...relay, format: "openai" },
    ]);
    const mode = async (name: string): Promise<void> => {
      await page.locator(".ai-mode-trigger").click();
      await page.getByRole("menuitemradio", { name, exact: true }).click();
    };
    const selections = [
      ["Ask", "Claude Sonnet 5.6", "Anthropic 官方"],
      ["Plan", "Claude Sonnet 5.6", "工作中转站"],
      ["Debug", "GPT-6.2 Sol", "OpenAI 官方"],
      ["Agent", "Claude Sonnet 5.6", "Anthropic 官方 · 公司"],
    ];
    for (const [name, label, provider] of selections) {
      await mode(name);
      await picker.click();
      const choices = page.getByRole("option");
      if (name === "Agent") {
        await expect(choices).toHaveCount(8);
        await expect(page.getByRole("option", { name: /工作中转站|OpenAI/ })).toHaveCount(0);
      } else if (name === "Ask") {
        const list = page.getByRole("listbox", { name: "模型" });
        expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
        expect(
          await list.evaluate((el) => {
            const edge = el.getBoundingClientRect().bottom;
            return [...el.querySelectorAll('[role="option"]')].every((option) => {
              const { top, bottom } = option.getBoundingClientRect();
              return top >= edge - 1 || bottom <= edge + 1;
            });
          }),
        ).toBe(true);
        await choices.last().scrollIntoViewIfNeeded();
        await expect(choices.last()).toBeInViewport({ ratio: 0.99 });
      }
      await page.getByRole("option", { name: label + " · " + provider, exact: true }).click();
      await expect(picker.locator(".ai-selected-provider")).toHaveText(provider);
    }
    await page.reload();
    await size(800);
    await page.getByTestId("titlebar-toggle-ai").click();
    for (const [name, label, provider] of selections) {
      await mode(name);
      await expect(picker.locator(".ai-selected-provider")).toHaveText(provider);
      await expect(picker.locator(".ai-model-name")).toHaveText(label);
      expect(
        await picker.evaluate((el) => {
          const source = el.querySelector(".ai-selected-provider")!;
          const actions = document.querySelector(".ai-composer-actions")!;
          return (
            source.scrollWidth <= source.clientWidth + 1 &&
            el.getBoundingClientRect().right <= actions.getBoundingClientRect().left
          );
        }),
      ).toBe(true);
    }
  }));

test("三组十个模型在桌面和抽屉中均完整显示，底栏不遮挡选项", async () =>
  inApp(async ({ page, picker, size }) => {
    await size(1440);
    await seed(page, [primary, relay, openai]);
    for (const width of [1440, 800]) {
      await size(width);
      if (width === 800) await page.getByTestId("titlebar-toggle-ai").click();
      await picker.click();
      const options = page.getByRole("option");
      await expect(options).toHaveCount(10);
      await expect(options.last()).toBeInViewport({ ratio: 0.99 });
      expect(
        await options
          .last()
          .evaluate(
            (el) =>
              el.getBoundingClientRect().bottom <=
              document.querySelector(".ai-model-manage")!.getBoundingClientRect().top,
          ),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("listbox", { name: "模型" })).toHaveCount(0);
      await expect(picker).toBeVisible();
      await expect(picker).toBeFocused();
    }
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
  }));

test("四家官方账号分别添加、选择并恢复，Agent 仅列出已接入工具的 Claude", async () =>
  inApp(async ({ page, size, picker, btn }) => {
    await size(1440);
    await picker.click();
    for (const kind of ["anthropic", "openai", "deepseek", "gemini"] as const) {
      const config = initialProvider(kind);
      await page.locator("#provider-add").click();
      await page.getByLabel("供应商类型").selectOption(kind);
      await expect(page.locator(".provider-fixed")).toContainText(config.baseUrl);
      await expect(page.locator(".provider-models input:checked")).toHaveCount(
        config.models.length,
      );
      await page.getByLabel("API Key", { exact: true }).fill("test-" + kind + "-1234");
      await btn("保存").click();
      await expect(page.locator(".provider-list")).toContainText(config.name);
    }
    for (const [label, name] of [
      ["Claude Fable 5.2", "Anthropic 官方"],
      ["Claude Opus 5.6", "Anthropic 官方"],
      ["GPT-6.1 Terra", "OpenAI 官方"],
      ["DeepSeek V4.1 Flash", "DeepSeek 官方"],
      ["Gemini 4 Carbon", "Gemini 官方"],
    ]) {
      await picker.click();
      await expect(page.getByRole("option")).toHaveCount(14);
      await page.getByRole("option", { name: label + " · " + name, exact: true }).click();
      await expect(picker.locator(".ai-model-name")).toHaveText(label);
      await expect(picker.locator(".ai-selected-provider")).toHaveText(name);
    }
    await page.reload();
    await expect(picker).toContainText("Gemini 4 Carbon");
    await page.locator(".ai-mode-trigger").click();
    await page.getByRole("menuitemradio", { name: "Agent" }).click();
    await picker.click();
    await expect(page.getByRole("option")).toHaveCount(4);
    await expect(page.getByRole("option", { name: /Claude/ })).toHaveCount(4);
  }));
