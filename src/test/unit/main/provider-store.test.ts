import { mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import {
  initialProvider,
  providerOptions,
  normalizeUrl,
  OFFICIAL,
} from "../../../shared/models/providers";
import { ProviderStore } from "../../../main/providers/provider-store";
import { listModels } from "../../../main/providers/model-listing";

const keys = new Map<string, string>();
const vault = {
  isEncryptionAvailable: () => true,
  encryptString: (s: string): Buffer => {
    const id = String(keys.size);
    keys.set(id, s);
    return Buffer.from(id);
  },
  decryptString: (b: Buffer): string => keys.get(b.toString())!,
};
const empty = {
  claude: { apiKey: "", baseUrl: OFFICIAL.anthropic, model: "" },
  openai: { apiKey: "", baseUrl: OFFICIAL.openai, model: "" },
};
const official = { ...initialProvider("anthropic"), apiKey: "test-secret-1234" };
const relay = {
  ...official,
  kind: "relay" as const,
  baseUrl: "https://relay.example/ai/v1/",
  name: "备用",
  apiKey: "other-secret-5678",
};
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mindcode-store-"));
});
afterEach(() => {
  keys.clear();
  rmSync(dir, { recursive: true, force: true });
});

describe("供应商配置", () => {
  it("分开保存密钥与配置，保持同名模型的请求目标，删除后原键失效", () => {
    const s = new ProviderStore(dir, vault, empty);
    s.save(official);
    s.save(relay);
    const rows = s.list();
    expect(JSON.stringify(rows)).not.toContain(official.apiKey);
    for (const file of readdirSync(dir))
      expect(readFileSync(join(dir, file), "utf8")).not.toContain("secret-");
    const [a, b] = rows.map((p) => providerOptions([p])[0]);
    expect(a.model).toBe(b.model);
    expect(a.id).not.toBe(b.id);
    const restarted = new ProviderStore(dir, vault, empty);
    expect(restarted.resolve(a.id)).toMatchObject({
      provider: { baseUrl: OFFICIAL.anthropic },
      apiKey: official.apiKey,
    });
    expect(restarted.resolve(b.id)).toMatchObject({
      provider: { baseUrl: "https://relay.example/ai" },
      apiKey: relay.apiKey,
    });
    restarted.save({ ...rows[1], name: "新名称", apiKey: "" });
    expect(restarted.resolve(b.id).apiKey).toBe(relay.apiKey);
    restarted.save({ ...rows[1], apiKey: "replacement" });
    expect(() => restarted.resolve(b.id)).toThrow(/变更/);
    const updated = providerOptions([restarted.list()[1]])[0];
    expect(restarted.resolve(updated.id).apiKey).toBe("replacement");
    restarted.remove(rows[1].id);
    expect(() => restarted.resolve(updated.id)).toThrow(/变更/);
    expect(readdirSync(dir).filter((f) => f.endsWith(".key"))).toHaveLength(1);
  });
  it("改地址或协议不能借用原有密钥测试、获取列表或保存", () => {
    const s = new ProviderStore(dir, vault, empty);
    s.save(relay);
    const p = s.list()[0];
    for (const draft of [
      { ...p, baseUrl: "https://another.example" },
      { ...p, format: "openai" as const },
    ]) {
      expect(() => s.target(draft)).toThrow(/重新填写/);
      expect(() => s.save(draft)).toThrow(/重新填写/);
    }
    const ref = providerOptions([p])[0].id;
    s.save({ ...p, baseUrl: "https://new.example", apiKey: "another-key" });
    expect(() => s.resolve(ref)).toThrow(/变更/);
  });
  it("停用再启用也不恢复排队中旧请求的权限", () => {
    const s = new ProviderStore(dir, vault, empty);
    s.save(relay);
    const ref = providerOptions(s.list())[0].id;
    s.save({ ...s.list()[0], enabled: false });
    s.save({ ...s.list()[0], enabled: true });
    expect(() => s.resolve(ref)).toThrow(/变更/);
  });
  it("只导入一次，用户删除后重启不再恢复", () => {
    const env = {
      ...empty,
      claude: { ...empty.claude, apiKey: "from-env" },
      openai: { ...empty.openai, apiKey: "from-relay", baseUrl: "https://other.example/v1" },
    };
    const s = new ProviderStore(dir, vault, env);
    expect(s.list().map((p) => p.kind)).toEqual(["anthropic", "relay"]);
    for (const p of s.list()) s.remove(p.id);
    expect(new ProviderStore(dir, vault, env).list()).toEqual([]);
  });
  it("没有系统密钥存储时环境配置只读，不落盘", () => {
    const locked = { ...vault, isEncryptionAvailable: () => false };
    const s = new ProviderStore(dir, locked, {
      ...empty,
      claude: { ...empty.claude, apiKey: "from-env" },
    });
    expect(s.list()[0].readOnly).toBe(true);
    expect(s.resolve(providerOptions(s.list())[0].id).apiKey).toBe("from-env");
    expect(() => s.remove(s.list()[0].id)).toThrow();
    expect(() => new ProviderStore(dir, locked, empty).save(relay)).toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });
  it("读取错误不可用空清单覆盖", () => {
    const path = join(dir, "providers.json");
    writeFileSync(path, "broken");
    expect(() => new ProviderStore(dir, vault, empty)).toThrow();
    expect(readFileSync(path, "utf8")).toBe("broken");
  });
  it.each([
    "http://relay.example/v1",
    "http://192.168.1.1",
    "https://user:password@relay.example",
    "https://relay.example?a",
    "https://relay.example#x",
    "file:///tmp",
  ])("拒绝地址 %s", (url) => {
    expect(normalizeUrl(url, "openai")).toBe("");
  });
  it("仅回环允许 HTTP，按协议规范化路径", () => {
    expect(normalizeUrl("http://127.0.0.1:8000/v1/", "anthropic")).toBe("http://127.0.0.1:8000");
    expect(normalizeUrl("http://[::1]/v1/", "openai")).toBe("http://[::1]/v1");
  });
});

describe("测试连接与获取模型", () => {
  it("只访问模型清单并过滤、去重", async () => {
    const get = vi.fn(async () =>
      JSON.stringify({
        data: ["gpt-test", "claude-test", "other", "gpt-test"].map((id) => ({ id })),
      }),
    );
    const s = new ProviderStore(dir, vault, empty);
    expect(await listModels(s.target(relay), get)).toEqual(["claude-test", "gpt-test"]);
    expect(get).toHaveBeenCalledWith(
      "https://relay.example/ai/v1/models?limit=1000",
      expect.objectContaining({ "x-api-key": relay.apiKey }),
    );
    expect(s.list()).toEqual([]);
  });
  it("网页、异常结构和底层网络错误不透出凭据", async () => {
    for (const read of [
      async (): Promise<string> => "<html>test-secret-1234",
      async (): Promise<string> => "{}",
      async (): Promise<string> => {
        throw Error(official.apiKey);
      },
    ]) {
      await expect(
        listModels({ baseUrl: OFFICIAL.openai, format: "openai", key: official.apiKey }, read),
      ).rejects.toThrow(
        /^(接口未返回有效模型列表，请检查地址或手动添加|连接失败，请检查网络和接口地址)$/,
      );
    }
  });
});

describe("官方模型目录更新", () => {
  it("旧账号保留版本、禁用项、引用和密钥，补齐新型号且不改中转站", () => {
    const s = new ProviderStore(dir, vault, empty);
    const old = [
      { id: "claude-fable-5-2", enabled: true },
      { id: "claude-opus-5-5", enabled: false },
      { id: "claude-sonnet-5-5", enabled: true },
      { id: "claude-haiku-5-5", enabled: true },
    ];
    s.save({ ...official, models: old });
    s.save({ ...relay, models: old });
    const gpt = initialProvider("openai");
    s.save({
      ...gpt,
      apiKey: "example-7890",
      models: gpt.models.filter((m) => m.id !== "gpt-6.1-terra"),
    });
    const previous = providerOptions(s.list()).find((m) => m.model === "claude-sonnet-5-5")!;
    const restarted = new ProviderStore(dir, vault, empty);
    const [claude, custom, openai] = restarted.list();
    expect(restarted.resolve(previous.id)).toMatchObject({
      apiKey: official.apiKey,
      option: { model: previous.model },
    });
    expect(claude.models).toEqual([
      ...old,
      { id: "claude-opus-5-6", enabled: false },
      { id: "claude-sonnet-5-6", enabled: true },
    ]);
    expect(custom.models).toEqual(old);
    expect(openai.models).toContainEqual({ id: "gpt-6.1-terra", enabled: true });
    restarted.save(claude);
    expect(new ProviderStore(dir, vault, empty).list()).toEqual(restarted.list());
  });
  it.each([
    ["deepseek", "https://api.deepseek.com", "deepseek-flash"],
    ["gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-helium"],
  ] as const)("%s 的请求目标与密钥独立，禁止跨厂商混用官方模型", async (kind, baseUrl, id) => {
    const s = new ProviderStore(dir, vault, empty);
    const draft = { ...initialProvider(kind), apiKey: "example-key-4567" };
    expect(draft).toMatchObject({ format: "openai", baseUrl });
    expect(() => s.save({ ...draft, baseUrl: OFFICIAL.openai })).toThrow(/中转站/);
    expect(() => s.save({ ...draft, format: "anthropic" })).toThrow(/格式/);
    expect(() => s.save({ ...draft, models: initialProvider("openai").models })).toThrow(/模型/);
    s.save(draft);
    const [row] = s.list();
    const get = vi.fn(async () => JSON.stringify({ data: [{ id }] }));
    expect(await listModels(s.target(row), get)).toEqual([id]);
    expect(get).toHaveBeenCalledWith(baseUrl + "/models", {
      Authorization: "Bearer " + draft.apiKey,
    });
    const option = providerOptions([row]).find((m) => m.model === id)!;
    expect(s.resolve(option.id)).toMatchObject({
      apiKey: draft.apiKey,
      provider: { baseUrl },
      option: { family: kind, toolCapable: true, vision: true },
    });
    expect(
      providerOptions([{ ...row, kind: "relay", format: "anthropic" }]).every(
        (m) => !m.toolCapable && !m.vision,
      ),
    ).toBe(true);
  });
});
