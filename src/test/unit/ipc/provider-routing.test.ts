import { expect, vi, it, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  initialProvider,
  providerOptions,
  type ProviderView,
} from "../../../shared/models/providers";
import { registerAIHandlers } from "../../../main/ipc/ai-handlers";
import type { IPCContext } from "../../../main/ipc/types";
import type { IPCResult } from "../../../shared/types/ipc";
import type { AIProviderConfig } from "../../../shared/types/ai";

const { handlers, requests } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => Promise<IPCResult>>(),
  requests: [] as AIProviderConfig[],
}));
const dir = mkdtempSync(join(tmpdir(), "mindcode-routing-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
vi.mock("electron", () => ({
  ipcMain: { on: vi.fn(), handle: handlers.set.bind(handlers) },
  app: { getPath: () => dir },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value).reverse(),
    decryptString: (b: Buffer) => b.reverse().toString(),
  },
}));
vi.mock("../../../core/ai/config", () => ({
  DEFAULT_BASE_URLS: { claude: "https://test.example", openai: "https://test.example/v1" },
  defaultAIConfig: { claude: { apiKey: "" }, openai: { apiKey: "" } },
}));
vi.mock("../../../core/ai/providers/claude", () => ({
  ClaudeProvider: class {
    constructor(private config: AIProviderConfig) {}
    async chat(): Promise<string> {
      requests.push(this.config);
      await Promise.resolve();
      if (this.config.baseUrl === "https://relay.example")
        throw Error("private diagnostic: " + this.config.apiKey);
      return "ok";
    }
  },
}));
const sender = {};
const ctx = { getMainWindow: () => ({ webContents: sender }) } as unknown as IPCContext;

it("并发请求相同型号时地址和密钥各自独立。未知异常不返回原文，停用后旧请求不得改发", async () => {
  registerAIHandlers(ctx);
  const call = (name: string, arg: unknown): Promise<IPCResult> =>
    handlers.get(name)!({ sender }, arg);
  const official = { ...initialProvider("anthropic"), apiKey: "official-key-2345" };
  const relay = {
    ...official,
    name: "我的中转站",
    kind: "relay",
    baseUrl: "https://relay.example/v1",
    apiKey: "alternate-key-6789",
  };
  for (const name of [
    "providers:list",
    "providers:save",
    "providers:remove",
    "providers:models",
    "ai-chat",
  ]) {
    expect(await handlers.get(name)!({ sender: {} }, relay)).toEqual({ success: false });
  }
  await call("providers:save", official);
  const result = await call("providers:save", relay);
  const rows = result.data as ProviderView[];
  const [a, b] = rows.map((row) => providerOptions([row])[0]);
  const chat = (model: string): Promise<IPCResult> => call("ai-chat", { model, messages: [] });
  const [ok, failed] = await Promise.all([chat(a.id), chat(b.id)]);
  expect(ok.data).toBe("ok");
  expect(failed.success).toBe(false);
  expect(failed.error).toContain("我的中转站 · " + b.model);
  expect(JSON.stringify(failed)).not.toContain("alternate-key");
  expect(requests).toEqual(
    expect.arrayContaining([
      { apiKey: official.apiKey, baseUrl: official.baseUrl, model: a.model },
      { apiKey: relay.apiKey, baseUrl: "https://relay.example", model: b.model },
    ]),
  );
  await call("providers:save", { ...rows[1], enabled: false });
  expect((await chat(b.id)).success).toBe(false);
  expect((await chat(a.model)).success).toBe(false);
  expect(requests).toHaveLength(2);
});
