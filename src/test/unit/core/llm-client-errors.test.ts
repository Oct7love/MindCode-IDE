/**
 * LLMClient 的路由与出错行为：
 * - 按模型目录把请求发给对应供应商；已删除的旧型号不落到任何供应商。
 * - 出错不换模型：只调用用户选的那个模型，错误分类后原样交给调用方。
 * - 给用户的报错写明供应商、模型和原因，不含 Key。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LLMClient, classifyError, getUserFriendlyError } from "../../../core/ai/llm-client";
import type { LLMStreamCallbacks } from "../../../core/ai/llm-client";
import type { AIProvider, ChatMessage, StreamCallbacks } from "../../../shared/types/ai";

const messages: ChatMessage[] = [{ role: "user", content: "hi" }];

type StreamFn = (messages: ChatMessage[], callbacks: StreamCallbacks) => Promise<void>;

const claudeStream = vi.fn<StreamFn>();
const openaiStream = vi.fn<StreamFn>();

function fakeProvider(name: "claude" | "openai", stream: StreamFn): AIProvider {
  return {
    name,
    displayName: name,
    models: [],
    chat: async (): Promise<string> => "",
    chatStream: stream,
    countTokens: (): number => 1,
    setModel(): AIProvider {
      return this;
    },
  };
}

function makeCallbacks(over: Partial<LLMStreamCallbacks> = {}): LLMStreamCallbacks {
  return { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn(), ...over };
}

let client: LLMClient;

beforeEach(() => {
  claudeStream.mockReset().mockImplementation(async (_m, cb) => cb.onComplete("ok"));
  openaiStream.mockReset().mockImplementation(async (_m, cb) => cb.onComplete("ok"));
  client = new LLMClient(
    new Map<string, AIProvider>([
      ["claude", fakeProvider("claude", claudeStream)],
      ["openai", fakeProvider("openai", openaiStream)],
    ]),
  );
});

describe("LLMClient 路由", () => {
  it("Claude 型号发给 claude 供应商，GPT 型号发给 openai 供应商", async () => {
    await client.chatStream({ model: "claude-sonnet-5-5", messages }, makeCallbacks());
    expect(claudeStream).toHaveBeenCalledTimes(1);
    expect(openaiStream).not.toHaveBeenCalled();

    await client.chatStream({ model: "gpt-6.2-sol", messages }, makeCallbacks());
    expect(openaiStream).toHaveBeenCalledTimes(1);
    expect(claudeStream).toHaveBeenCalledTimes(1);
  });

  it("已删除的旧型号不会落到任何供应商，直接报未知模型", async () => {
    for (const old of [
      "deepseek-chat",
      "glm-4.7",
      "codesuc-opus",
      "claude-opus-4-6",
      "[次]gemini-3-pro-preview",
    ]) {
      const onError = vi.fn();
      await client.chatStream({ model: old, messages }, makeCallbacks({ onError }));
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ message: `未知模型: ${old}` }),
      );
    }
    expect(claudeStream).not.toHaveBeenCalled();
    expect(openaiStream).not.toHaveBeenCalled();
  });

  it("非流式请求遇到未知模型：不调用供应商，返回失败", async () => {
    const res = await client.chat({ model: "deepseek-chat", messages });
    expect(res.success).toBe(false);
    expect(res.error?.message).toBe("未知模型: deepseek-chat");
  });
});

describe("出错不换模型", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("流式请求出错：只调用一次供应商，不换模型，错误分类后交给调用方", async () => {
    claudeStream.mockImplementation(async (_m, cb) =>
      cb.onError(new Error("API Error 529: overloaded")),
    );
    const onError = vi.fn();
    await client
      .chatStream({ model: "claude-opus-5-5", messages }, makeCallbacks({ onError }))
      .catch(() => {});
    expect(claudeStream).toHaveBeenCalledTimes(1);
    expect(openaiStream).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: "capacity" }));
  });

  it("流式完成时只报告用户选的模型", async () => {
    const onComplete = vi.fn();
    await client.chatStream({ model: "claude-opus-5-5", messages }, makeCallbacks({ onComplete }));
    expect(onComplete).toHaveBeenCalledWith("ok", { model: "claude-opus-5-5" });
  });

  it("非流式请求重试时始终是同一个模型", async () => {
    vi.useFakeTimers();
    const models: string[] = [];
    let calls = 0;
    const provider: AIProvider = {
      ...fakeProvider("claude", claudeStream),
      setModel(model: string): AIProvider {
        models.push(model);
        return this;
      },
      chat: async (): Promise<string> => {
        calls += 1;
        if (calls < 3) throw Object.assign(new Error("Rate limit reached"), { status: 429 });
        return "done";
      },
    };
    const retryClient = new LLMClient(new Map<string, AIProvider>([["claude", provider]]));
    const pending = retryClient.chat({ model: "claude-sonnet-5-5", messages });
    await vi.runAllTimersAsync();
    const res = await pending;
    expect(res).toEqual({ success: true, data: "done", model: "claude-sonnet-5-5" });
    expect(calls).toBe(3);
    expect(new Set(models)).toEqual(new Set(["claude-sonnet-5-5"]));
  });

  it("没配 Key：不发请求，报 no_key", async () => {
    const noKey: AIProvider = {
      ...fakeProvider("claude", claudeStream),
      isConfigured: (): boolean => false,
    };
    const c = new LLMClient(new Map<string, AIProvider>([["claude", noKey]]));
    const onError = vi.fn();
    await c.chatStream({ model: "claude-sonnet-5-5", messages }, makeCallbacks({ onError }));
    expect(claudeStream).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: "no_key" }));

    const res = await c.chat({ model: "claude-sonnet-5-5", messages });
    expect(res.success).toBe(false);
    expect(res.error?.type).toBe("no_key");
  });

  it("Key 无效连续三次后，报的仍是 Key 无效，而不是“已暂停”", async () => {
    claudeStream.mockImplementation(async (_m, cb) =>
      cb.onError(new Error("API Error 401: invalid x-api-key")),
    );
    const types: string[] = [];
    for (let i = 0; i < 4; i += 1)
      await client
        .chatStream(
          { model: "claude-sonnet-5-5", messages },
          makeCallbacks({ onError: (e) => types.push(e.type) }),
        )
        .catch(() => {});
    expect(types).toEqual(["auth", "auth", "auth", "auth"]);
  });
});

describe("工具调用的能力检查", () => {
  const tool = {
    name: "read_file",
    description: "读文件",
    parameters: { type: "object" as const, properties: {}, required: [] },
  };

  it("带工具的请求落到不支持工具的模型：不调用供应商，报 unsupported", async () => {
    const onError = vi.fn();
    await client.chatStream(
      { model: "gpt-6.3-astra", messages, tools: [tool] },
      makeCallbacks({ onError }),
    );
    expect(openaiStream).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: "unsupported" }));
  });

  it("tools 是空数组时按普通聊天处理", async () => {
    await client.chatStream({ model: "gpt-6.3-astra", messages, tools: [] }, makeCallbacks());
    expect(openaiStream).toHaveBeenCalledTimes(1);
  });

  it("Claude 型号带工具时走 chatWithTools", async () => {
    const withTools = vi.fn<NonNullable<AIProvider["chatWithTools"]>>(async (_m, _t, cb) =>
      cb.onComplete("ok"),
    );
    const c = new LLMClient(
      new Map<string, AIProvider>([
        ["claude", { ...fakeProvider("claude", claudeStream), chatWithTools: withTools }],
      ]),
    );
    await c.chatStream({ model: "claude-sonnet-5-5", messages, tools: [tool] }, makeCallbacks());
    expect(withTools).toHaveBeenCalledTimes(1);
    expect(claudeStream).not.toHaveBeenCalled();
  });
});

describe("连接中断不等于用户停止", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("流中途断开（Node 报 aborted）而用户没有点停止：报网络错误，不是“已停止”", async () => {
    claudeStream.mockImplementation(async (_m, cb) => cb.onError(new Error("aborted")));
    const onError = vi.fn();
    await client
      .chatStream({ model: "claude-sonnet-5-5", messages }, makeCallbacks({ onError }))
      .catch(() => {});
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: "network" }));
  });

  it("用户点了停止：仍是 cancelled", async () => {
    const abort = new AbortController();
    claudeStream.mockImplementation(async (_m, cb) => {
      abort.abort();
      cb.onError(new Error("aborted"));
    });
    const onError = vi.fn();
    await client.chatStream(
      { model: "claude-sonnet-5-5", messages, signal: abort.signal },
      makeCallbacks({ onError }),
    );
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: "cancelled" }));
  });

  it("非流式请求遇到连接中断：按网络错误用同一个模型重试", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const provider: AIProvider = {
      ...fakeProvider("claude", claudeStream),
      chat: async (): Promise<string> => {
        calls += 1;
        if (calls < 2) throw new Error("aborted");
        return "done";
      },
    };
    const c = new LLMClient(new Map<string, AIProvider>([["claude", provider]]));
    const pending = c.chat({ model: "claude-sonnet-5-5", messages });
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ success: true, data: "done", model: "claude-sonnet-5-5" });
    expect(calls).toBe(2);
  });
});

describe("getStats 报告哪些系列配了 Key", () => {
  it("只给布尔值，不含 Key", () => {
    const c = new LLMClient(
      new Map<string, AIProvider>([
        ["claude", { ...fakeProvider("claude", claudeStream), isConfigured: () => false }],
        ["openai", { ...fakeProvider("openai", openaiStream), isConfigured: () => true }],
      ]),
    );
    expect(c.getStats().configured).toEqual({ claude: false, gpt: true });
  });
});

describe("classifyError", () => {
  it.each<[string | Error, string, boolean]>([
    ["API Error 401: invalid x-api-key", "auth", false],
    ["API Error 400: Your credit balance is too low", "billing", false],
    [
      Object.assign(new Error("You exceeded your current quota (insufficient_quota)"), {
        status: 429,
      }),
      "billing",
      false,
    ],
    [Object.assign(new Error("Rate limit reached"), { status: 429 }), "rate_limit", true],
    ["API Error 529: Overloaded", "capacity", true],
    ["API Error 500: internal", "server", true],
    // 旧实现只要消息里含 "rate" 就判成限流并重试
    ["Failed to generate a moderate response", "unknown", false],
    ["connect ECONNREFUSED 1.2.3.4:443", "network", true],
    ["Stream idle timeout (30s no data)", "timeout", true],
    [Object.assign(new Error("模型拒绝回答这个请求"), { name: "RefusalError" }), "refusal", false],
    // 连接类故障的常见原文：Node 的 socket hang up、证书错误、OpenAI SDK 的 Connection error.
    ["socket hang up", "network", true],
    ["Connection error.", "network", true],
    ["unable to verify the first certificate", "network", true],
    ["self-signed certificate in certificate chain", "network", true],
    ["getaddrinfo EAI_AGAIN api.example.com", "network", true],
  ])("%s → %s", (input, type, retryable) => {
    const c = classifyError(typeof input === "string" ? new Error(input) : input);
    expect([c.type, c.retryable]).toEqual([type, retryable]);
  });

  it("看起来像取消的错误：已知用户没有取消时算网络错误，否则算取消", () => {
    const dropped = new Error("aborted");
    expect(classifyError(dropped, { aborted: false }).type).toBe("network");
    expect(classifyError(dropped, { aborted: false }).retryable).toBe(true);
    expect(classifyError(dropped, { aborted: true }).type).toBe("cancelled");
    expect(classifyError(dropped).type).toBe("cancelled");
  });
});

describe("getUserFriendlyError", () => {
  it("带供应商和模型名，不带 Key", () => {
    const text = getUserFriendlyError(
      {
        type: "unknown",
        message: "Incorrect API key provided: sk-proj-abcd1234****wxyz, token=SECRET-123",
        retryable: false,
      },
      { model: "gpt-6.2-sol", secrets: ["SECRET-123", ""] },
    );
    expect(text.startsWith("【OpenAI 官方 · gpt-6.2-sol】")).toBe(true);
    expect(text).not.toContain("sk-proj-abcd1234");
    expect(text).not.toContain("SECRET-123");
  });

  it("没配 Key 时只说缺的那一个变量，并说明 .env 在程序目录、不在工作区", () => {
    const of = (model: string): string =>
      getUserFriendlyError({ type: "no_key", message: "", retryable: false }, { model });
    const claude = of("claude-sonnet-5-5");
    expect(claude.startsWith("【Anthropic 官方 · claude-sonnet-5-5】还没有配置")).toBe(true);
    expect(claude).toContain("MINDCODE_CLAUDE_API_KEY");
    expect(claude).not.toContain("MINDCODE_OPENAI_API_KEY");
    expect(claude).toContain("不是你打开的工作区");
    expect(claude).toContain("改选 GPT 型号（GPT 暂时只能聊天，不能用于 Agent）");
    const gpt = of("gpt-6.2-sol");
    expect(gpt).toContain("MINDCODE_OPENAI_API_KEY");
    expect(gpt).not.toContain("MINDCODE_CLAUDE_API_KEY");
    expect(gpt).toContain("改选 Claude 型号");
  });

  it("拒答带类别时把类别显示出来", () => {
    expect(
      getUserFriendlyError(
        {
          type: "refusal",
          message: "模型拒绝回答这个请求（类别：要求输出内部推理 reasoning_extraction）",
          retryable: false,
        },
        { model: "claude-sonnet-5-5" },
      ),
    ).toBe(
      "【Anthropic 官方 · claude-sonnet-5-5】模型拒绝回答这个请求（类别：要求输出内部推理 reasoning_extraction）",
    );
  });

  it("各类错误都有中文原因，取消只显示“已停止”", () => {
    const of = (type: Parameters<typeof getUserFriendlyError>[0]["type"]): string =>
      getUserFriendlyError({ type, message: "", retryable: false }, { model: "claude-opus-5-5" });
    expect(of("cancelled")).toBe("已停止");
    expect(of("auth")).toBe("【Anthropic 官方 · claude-opus-5-5】API Key 无效或没有权限");
    expect(of("billing")).toContain("余额或额度不足");
    expect(of("rate_limit")).toContain("限流");
    expect(of("refusal")).toContain("拒绝回答");
    expect(of("unsupported")).toContain("暂不支持 Agent 工具调用");
    expect(of("unknown")).toBe("【Anthropic 官方 · claude-opus-5-5】请求失败");
  });

  it("目录里没有的模型写“未知供应商”", () => {
    expect(
      getUserFriendlyError(
        { type: "unknown", message: "未知模型: deepseek-chat", retryable: false },
        { model: "deepseek-chat" },
      ),
    ).toBe("【未知供应商 · deepseek-chat】未知模型: deepseek-chat");
  });
});
