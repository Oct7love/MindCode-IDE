/**
 * OpenAIProvider 对 GPT-6 系列的适配：Chat Completions 上 max_tokens 已弃用、
 * 开启推理时自定义 temperature / top_p 可能被拒绝，所以只发 max_completion_tokens。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { create, responses } = vi.hoisted(() => ({ create: vi.fn(), responses: vi.fn() }));
vi.mock("openai", () => ({
  default: class FakeOpenAI {
    responses = { create: responses };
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
  responses.mockReset();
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

  it("GPT 带工具时使用无状态 Responses API", async () => {
    responses.mockResolvedValue([
      {
        type: "response.completed",
        response: {
          output: [{ type: "message", content: [{ type: "output_text", text: "你好" }] }],
        },
      },
    ]);
    const onComplete = vi.fn();
    await provider.chatWithTools(messages, [tool], {
      onToken: vi.fn(),
      onToolCall: vi.fn(),
      onComplete,
      onError: vi.fn(),
    });
    expect(responses.mock.calls[0][0]).toMatchObject({
      model: "gpt-6.2-sol",
      max_output_tokens: 32000,
      store: false,
      tools: [{ name: tool.name, strict: false }],
    });
    expect(create).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledWith("你好");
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

const withImage: ChatMessage[] = [
  {
    role: "user",
    content: "请读图",
    images: [
      { mimeType: "image/png", data: "eA==" },
      { mimeType: "image/jpeg", data: "data:image/jpeg;base64,eQ==" },
    ],
  },
];
function callbacks(): Record<
  "onToken" | "onToolCall" | "onComplete" | "onError",
  ReturnType<typeof vi.fn>
> {
  return { onToken: vi.fn(), onToolCall: vi.fn(), onComplete: vi.fn(), onError: vi.fn() };
}
it.each(["gpt-6.2-sol", "deepseek-flash", "gemini-4-carbon"])(
  "%s 普通及流式对话保留多张图片",
  async (model) => {
    const p = new OpenAIProvider({ apiKey: "test", model });
    create
      .mockResolvedValueOnce({ choices: [{ message: { content: "ok" } }] })
      .mockResolvedValueOnce(oneChunk());
    await p.chat(withImage);
    await p.chatStream(withImage, callbacks());
    expect(create).toHaveBeenCalledTimes(2);
    for (const [params] of create.mock.calls)
      expect(params.messages[0].content).toEqual([
        { type: "text", text: "请读图" },
        { type: "image_url", image_url: { url: "data:image/png;base64,eA==" } },
        { type: "image_url", image_url: { url: "data:image/jpeg;base64,eQ==" } },
      ]);
  },
);

it("DeepSeek Pro 禁止带图，纯文本工具仍可用", async () => {
  const p = new OpenAIProvider({ apiKey: "test", model: "deepseek-v4-pro" });
  const cb = callbacks();
  await expect(p.chat(withImage)).rejects.toThrow(/图片/);
  await p.chatWithTools(withImage, [tool], cb);
  expect(cb.onError).toHaveBeenCalledTimes(1);
  expect(create).not.toHaveBeenCalled();
  expect(responses).not.toHaveBeenCalled();
  responses.mockResolvedValue([
    {
      type: "response.completed",
      response: { output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }] },
    },
  ]);
  await p.chatWithTools(messages, [tool], cb);
  expect(cb.onComplete).toHaveBeenCalledWith("ok");
});

const validCall = { type: "function_call", call_id: "c1", name: "read_file", arguments: "{}" };
it.each([
  [{ type: "response.output_item.done", item: validCall }],
  [{ type: "response.incomplete", response: { output: [validCall] } }],
  [
    {
      type: "response.completed",
      response: { output: [validCall, { ...validCall, call_id: "c2", arguments: "{" }] },
    },
  ],
  [{ type: "response.completed", response: { output: [validCall, validCall] } }],
  [{ type: "response.completed", response: { output: [{ ...validCall, name: "not_allowed" }] } }],
  [{ type: "response.completed", response: { output: [{ ...validCall, status: "incomplete" }] } }],
])("截断、重复、非法或工具参数解析失败时整批不执行 %#", async (event) => {
  responses.mockResolvedValue([event]);
  const cb = callbacks();
  await provider.chatWithTools(messages, [tool], cb);
  expect(cb.onToolCall).not.toHaveBeenCalled();
  expect(cb.onComplete).not.toHaveBeenCalled();
  expect(cb.onError).toHaveBeenCalledOnce();
});

it("并行工具只在完成后触发一次，上下文不跨账号，最终回答后释放", async () => {
  const items = [
    { type: "reasoning", encrypted_content: "opaque-test" },
    validCall,
    { ...validCall, call_id: "c2" },
  ];
  responses.mockResolvedValueOnce([
    { type: "response.output_item.done", item: validCall },
    { type: "response.completed", response: { output: items } },
  ]);
  const cb = callbacks();
  await provider.chatWithTools(messages, [tool], cb);
  expect(cb.onToolCall).toHaveBeenCalledOnce();
  const calls = cb.onToolCall.mock.calls[0][0];
  expect(calls).toHaveLength(2);
  expect(JSON.stringify(calls)).not.toContain("opaque-test");
  const next: ChatMessage[] = [
    ...messages,
    { role: "assistant", toolCalls: calls, content: "" },
    { role: "tool", toolCallId: "c1", content: "1" },
    { role: "tool", toolCallId: "c2", content: "2" },
  ];
  const other = new OpenAIProvider({ apiKey: "test", model: "gpt-6.2-sol" }, "other-account");
  const rejected = callbacks();
  await other.chatWithTools(next, [tool], rejected);
  expect(rejected.onError).toHaveBeenCalledOnce();
  expect(responses).toHaveBeenCalledTimes(1);
  responses.mockResolvedValueOnce([
    {
      type: "response.completed",
      response: { output: [{ type: "message", content: [{ type: "output_text", text: "done" }] }] },
    },
  ]);
  await provider.chatWithTools(next, [tool], cb);
  expect(responses.mock.calls[1][0].input).toEqual([
    ...messages,
    ...items,
    { type: "function_call_output", call_id: "c1", output: "1" },
    { type: "function_call_output", call_id: "c2", output: "2" },
  ]);
  await provider.chatWithTools(next, [tool], rejected);
  expect(rejected.onError).toHaveBeenCalledTimes(2);
  expect(responses).toHaveBeenCalledTimes(2);
});

it("Gemini 组装跨分片参数，保留签名但不显示，拒绝无结束标记的调用", async () => {
  const p = new OpenAIProvider({ apiKey: "test", model: "gemini-4-carbon" });
  const extra_content = { google: { thought_signature: "test-signature" } };
  const parts = [
    {
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id: "c1",
                extra_content,
                function: { name: "read_file", arguments: '{"path":' },
              },
            ],
          },
        },
      ],
    },
    {
      choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"demo.txt"}' } }] } }],
    },
  ];
  create
    .mockResolvedValueOnce(parts)
    .mockResolvedValueOnce([...parts, { choices: [{ delta: {}, finish_reason: "tool_calls" }] }])
    .mockResolvedValueOnce([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }]);
  const cb = callbacks();
  await p.chatWithTools(messages, [tool], cb);
  expect(cb.onToolCall).not.toHaveBeenCalled();
  expect(cb.onError).toHaveBeenCalledOnce();
  await p.chatWithTools(messages, [tool], cb);
  const calls = cb.onToolCall.mock.calls[0][0];
  expect(calls[0].arguments).toEqual({ path: "demo.txt" });
  expect(JSON.stringify(calls)).not.toContain("test-signature");
  await p.chatWithTools(
    [
      ...messages,
      { role: "assistant", content: "", toolCalls: calls },
      { role: "tool", content: "ok", toolCallId: "c1" },
    ],
    [tool],
    cb,
  );
  expect(create.mock.calls[2][0].messages[1].tool_calls[0].extra_content).toEqual(extra_content);
  expect(cb.onComplete).toHaveBeenLastCalledWith("ok");
});

it.each(["stop", "length", "tool_calls", undefined])(
  "严格审核要求正常结束 %s",
  async (finish_reason) => {
    const client = new OpenAIProvider({ apiKey: "test-key", model: "gpt-6.2-sol" });
    create.mockResolvedValue(
      chunks({
        choices: [
          { delta: { content: '{"decision":"approve","reason":"within_scope"}' }, finish_reason },
        ],
      }),
    );
    const onComplete = vi.fn(),
      onIncomplete = vi.fn();
    await client.chatStream(messages, {
      onToken: vi.fn(),
      onComplete,
      onIncomplete,
      onError: vi.fn(),
    });
    expect(onComplete).toHaveBeenCalledTimes(finish_reason === "stop" ? 1 : 0);
    expect(onIncomplete).toHaveBeenCalledTimes(finish_reason === "stop" ? 0 : 1);
  },
);
