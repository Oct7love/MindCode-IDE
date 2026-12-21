/**
 * LLMClient 的路由与出错行为：
 * - 按模型目录把请求发给对应供应商；已删除的旧型号不落到任何供应商。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LLMClient } from "../../../core/ai/llm-client";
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
