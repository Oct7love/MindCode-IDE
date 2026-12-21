/**
 * OpenAIProvider 对 GPT-6 系列的适配：Chat Completions 上 max_tokens 已弃用、
 * 开启推理时自定义 temperature / top_p 可能被拒绝，所以只发 max_completion_tokens。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("openai", () => ({
  default: class FakeOpenAI {
    chat = { completions: { create } };
  },
}));

import { OpenAIProvider } from "../../../core/ai/providers/openai";
import type { ChatMessage, ToolSchema } from "../../../shared/types/ai";

const messages: ChatMessage[] = [{ role: "user", content: "hi" }];
const tool: ToolSchema = {
  name: "read_file",
  description: "读文件",
  parameters: { type: "object", properties: {}, required: [] },
};

async function* oneChunk(): AsyncGenerator<{ choices: { delta: { content: string } }[] }> {
  yield { choices: [{ delta: { content: "你好" } }] };
}

function expectAllowedParams(params: Record<string, unknown>): void {
  expect(params.max_completion_tokens).toBe(32000);
  for (const k of ["max_tokens", "temperature", "top_p"]) expect(params).not.toHaveProperty(k);
  expect(params.model).toBe("gpt-6.2-sol");
}

let provider: OpenAIProvider;

beforeEach(() => {
  create.mockReset();
  provider = new OpenAIProvider({ apiKey: "test-key", model: "gpt-6.2-sol" });
});

describe("OpenAIProvider 请求参数", () => {
  it("流式聊天：发 max_completion_tokens，不发 max_tokens / temperature / top_p", async () => {
    create.mockResolvedValue(oneChunk());
    const onComplete = vi.fn();
    await provider.chatStream(messages, { onToken: vi.fn(), onComplete, onError: vi.fn() });
    expectAllowedParams(create.mock.calls[0][0] as Record<string, unknown>);
    expect(onComplete).toHaveBeenCalledWith("你好");
  });

  it("非流式聊天同样", async () => {
    create.mockResolvedValue({ choices: [{ message: { content: "你好" } }] });
    expect(await provider.chat(messages)).toBe("你好");
    expectAllowedParams(create.mock.calls[0][0] as Record<string, unknown>);
  });

  it("带工具的流式请求同样", async () => {
    create.mockResolvedValue(oneChunk());
    await provider.chatWithTools(messages, [tool], {
      onToken: vi.fn(),
      onToolCall: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    });
    expectAllowedParams(create.mock.calls[0][0] as Record<string, unknown>);
  });
});
