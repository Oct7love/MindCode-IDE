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

type Chunk = {
  choices: { delta: { content?: string; refusal?: string }; finish_reason?: string }[];
};
async function* chunks(...list: Chunk[]): AsyncGenerator<Chunk> {
  for (const c of list) yield c;
}
async function streamResult(...list: Chunk[]): Promise<{ completed?: string; error?: Error }> {
  create.mockResolvedValue(chunks(...list));
  const out: { completed?: string; error?: Error } = {};
  await provider.chatStream(messages, {
    onToken: vi.fn(),
    onComplete: (t: string): void => {
      out.completed = t;
    },
    onError: (e: Error): void => {
      out.error = e;
    },
  });
  return out;
}

describe("OpenAIProvider 不把空回复当成正常完成", () => {
  it("流式：模型拒答（delta.refusal）→ RefusalError", async () => {
    const out = await streamResult(
      { choices: [{ delta: { refusal: "I can't help with that." } }] },
      { choices: [{ delta: {}, finish_reason: "stop" }] },
    );
    expect(out.completed).toBeUndefined();
    expect(out.error?.name).toBe("RefusalError");
  });

  it("流式：被内容过滤拦下（content_filter）且没有正文 → RefusalError", async () => {
    const out = await streamResult({ choices: [{ delta: {}, finish_reason: "content_filter" }] });
    expect(out.error?.name).toBe("RefusalError");
  });

  it("流式：只推理没出正文就到上限（length）→ 报错说明原因", async () => {
    const out = await streamResult({ choices: [{ delta: {}, finish_reason: "length" }] });
    expect(out.completed).toBeUndefined();
    expect(out.error?.message).toContain("用完了输出长度上限");
  });

  it("流式：什么都没返回 → 报错", async () => {
    const out = await streamResult();
    expect(out.completed).toBeUndefined();
    expect(out.error?.message).toContain("没有返回任何内容");
  });

  it("流式：正文写到一半到上限 → 照常完成", async () => {
    const out = await streamResult(
      { choices: [{ delta: { content: "写到一半" } }] },
      { choices: [{ delta: {}, finish_reason: "length" }] },
    );
    expect(out.error).toBeUndefined();
    expect(out.completed).toBe("写到一半");
  });

  it("非流式：拒答、到上限没正文、空响应都抛错", async () => {
    create.mockResolvedValue({
      choices: [{ message: { content: null, refusal: "no" }, finish_reason: "stop" }],
    });
    await expect(provider.chat(messages)).rejects.toMatchObject({ name: "RefusalError" });
    create.mockResolvedValue({
      choices: [{ message: { content: null }, finish_reason: "length" }],
    });
    await expect(provider.chat(messages)).rejects.toThrow("用完了输出长度上限");
    create.mockResolvedValue({ choices: [] });
    await expect(provider.chat(messages)).rejects.toThrow("没有返回任何内容");
  });
});

it.each(["deepseek-flash", "gemini-4-carbon"])(
  "%s 通过兼容接口发送原始模型 ID 和输出上限",
  async (model) => {
    const client = new OpenAIProvider({ apiKey: "test-key", model });
    create
      .mockResolvedValueOnce({ choices: [{ message: { content: "你好" }, finish_reason: "stop" }] })
      .mockResolvedValueOnce(oneChunk());
    expect(await client.chat(messages)).toBe("你好");
    const onComplete = vi.fn();
    await client.chatStream(messages, { onToken: vi.fn(), onComplete, onError: vi.fn() });
    expect(onComplete).toHaveBeenCalledWith("你好");
    for (const [params] of create.mock.calls) {
      expect(params).toMatchObject({ model, max_tokens: 32000 });
      expect(params).not.toHaveProperty("max_completion_tokens");
    }
  },
);
