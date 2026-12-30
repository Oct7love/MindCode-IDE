/**
 * ClaudeProvider 对当前型号（5.x）的适配：
 * - 请求体只含允许的字段，输出上限默认 32000（思考 token 也计入上限）。
 * - 响应以 thinking 块开头时只把正文交给调用方。
 * - 拒答、只思考就到上限、流中途的 error 事件都当作错误，不显示成空回复。
 *
 * 不联网：替换 provider 私有的 request()，用假的响应流喂 SSE 事件。
 */
import { EventEmitter } from "events";
import { describe, expect, it, vi } from "vitest";
import { ClaudeProvider } from "../../../core/ai/providers/claude";
import type { ChatMessage, ToolCallInfo, ToolSchema } from "../../../shared/types/ai";

const messages: ChatMessage[] = [
  { role: "system", content: "你是助手" },
  { role: "user", content: "hi" },
];
const tool: ToolSchema = {
  name: "read_file",
  description: "读文件",
  parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
};

interface Requester {
  request: (body: string, stream: boolean, signal?: AbortSignal) => Promise<unknown>;
}
interface StreamResult {
  body: Record<string, unknown>;
  tokens: string[];
  toolCalls: ToolCallInfo[];
  completed?: string;
  error?: Error;
}

function newProvider(): ClaudeProvider {
  return new ClaudeProvider({ apiKey: "test-key", model: "claude-sonnet-5-5" });
}

/** 假响应流：destroy(err) 像真实的流一样只发 error、不再发 end */
function fakeResponse(): EventEmitter & { destroy: (e?: Error) => void; destroyed: boolean } {
  const res = new EventEmitter() as EventEmitter & {
    destroy: (e?: Error) => void;
    destroyed: boolean;
  };
  res.destroyed = false;
  res.destroy = (e?: Error): void => {
    res.destroyed = true;
    if (e) res.emit("error", e);
  };
  return res;
}

async function runStream(
  events: object[],
  method: "chatStream" | "chatWithTools",
  input = messages,
): Promise<StreamResult> {
  const provider = newProvider();
  const res = fakeResponse();
  const request = vi
    .spyOn(provider as unknown as Requester, "request")
    .mockResolvedValue({ stream: res });
  const out: StreamResult = { body: {}, tokens: [], toolCalls: [] };
  const callbacks = {
    onToken: (t: string): void => void out.tokens.push(t),
    onToolCall: (calls: ToolCallInfo[]): void => void out.toolCalls.push(...calls),
    onComplete: (text: string): void => {
      out.completed = text;
    },
    onError: (e: Error): void => {
      out.error = e;
    },
  };
  if (method === "chatStream") await provider.chatStream(input, callbacks);
  else await provider.chatWithTools(input, [tool], callbacks);
  out.body = JSON.parse(request.mock.calls[0][0]) as Record<string, unknown>;
  for (const e of events) {
    if (res.destroyed) break;
    res.emit("data", Buffer.from(`event: message\ndata: ${JSON.stringify(e)}\n\n`));
  }
  if (!res.destroyed) res.emit("end");
  return out;
}

/** 响应体不是 SSE（如中转站用 200 返回一段 JSON 报错）时的原始分片 */
async function runRaw(
  chunks: (string | Buffer)[],
  method: "chatStream" | "chatWithTools",
): Promise<StreamResult> {
  const provider = newProvider();
  const res = fakeResponse();
  vi.spyOn(provider as unknown as Requester, "request").mockResolvedValue({ stream: res });
  const out: StreamResult = { body: {}, tokens: [], toolCalls: [] };
  const callbacks = {
    onToken: (t: string): void => void out.tokens.push(t),
    onToolCall: (calls: ToolCallInfo[]): void => void out.toolCalls.push(...calls),
    onComplete: (text: string): void => {
      out.completed = text;
    },
    onError: (e: Error): void => {
      out.error = e;
    },
  };
  if (method === "chatStream") await provider.chatStream(messages, callbacks);
  else await provider.chatWithTools(messages, [tool], callbacks);
  for (const c of chunks) res.emit("data", typeof c === "string" ? Buffer.from(c) : c);
  res.emit("end");
  return out;
}

async function runChat(data: object): Promise<{ body: Record<string, unknown>; text: string }> {
  const provider = newProvider();
  const request = vi.spyOn(provider as unknown as Requester, "request").mockResolvedValue({ data });
  const text = await provider.chat(messages);
  return { body: JSON.parse(request.mock.calls[0][0]) as Record<string, unknown>, text };
}

const thinkingThenText = [
  {
    type: "content_block_start",
    index: 0,
    content_block: { type: "thinking", thinking: "", signature: "" },
  },
  { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "abc" } },
  { type: "content_block_stop", index: 0 },
  { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "你好" } },
  { type: "content_block_stop", index: 1 },
  { type: "message_delta", delta: { stop_reason: "end_turn" } },
];

describe("ClaudeProvider 请求体", () => {
  it("带工具的流式请求只含允许的字段，输出上限 32000", async () => {
    const r = await runStream([{ type: "message_stop" }], "chatWithTools");
    expect(Object.keys(r.body).sort()).toEqual(
      ["max_tokens", "messages", "model", "stream", "system", "tools"].sort(),
    );
    expect(r.body.max_tokens).toBe(32000);
    expect(r.body.model).toBe("claude-sonnet-5-5");
  });

  it("普通流式和非流式请求不带采样参数、思考配置和 tool_choice", async () => {
    const s = await runStream([{ type: "message_stop" }], "chatStream");
    const c = await runChat({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
    for (const body of [s.body, c.body]) {
      for (const k of ["temperature", "top_p", "top_k", "thinking", "tool_choice"])
        expect(body).not.toHaveProperty(k);
      expect(body.max_tokens).toBe(32000);
    }
  });
});

describe("ClaudeProvider 流式响应", () => {
  for (const method of ["chatStream", "chatWithTools"] as const) {
    it(method + " 在多字节字符中间分块时保留中文与 emoji", async () => {
      const bytes = Buffer.from(
        'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"你好😀"}}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\ndata: {"type":"message_stop"}\n\n',
      );
      const r = await runRaw(
        Array.from(bytes, (byte) => Buffer.from([byte])),
        method,
      );
      expect(r.error).toBeUndefined();
      expect(r.tokens.join("")).toBe("你好😀");
      expect(r.completed).toBe("你好😀");
    });

    it(method + " 图文消息使用 Anthropic 的 text 字段", async () => {
      const r = await runStream([{ type: "message_stop" }], method, [
        { role: "user", content: "看图", images: [{ mimeType: "image/png", data: "YWJj" }] },
      ]);
      expect(r.body.messages).toEqual([
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/png", data: "YWJj" } },
            { type: "text", text: "看图" },
          ],
        },
      ]);
    });
  }

  it("先来思考块再来正文：只把正文交给调用方", async () => {
    const r = await runStream(thinkingThenText, "chatStream");
    expect(r.tokens.join("")).toBe("你好");
    expect(r.completed).toBe("你好");
    expect(r.error).toBeUndefined();
  });

  it("带工具的流同样忽略思考块", async () => {
    const r = await runStream(thinkingThenText, "chatWithTools");
    expect(r.completed).toBe("你好");
    expect(r.toolCalls).toEqual([]);
  });

  it.each(["chatStream", "chatWithTools"] as const)(
    "%s：拒答当作错误，不显示成空回复",
    async (m) => {
      const r = await runStream([{ type: "message_delta", delta: { stop_reason: "refusal" } }], m);
      expect(r.completed).toBeUndefined();
      expect(r.error?.name).toBe("RefusalError");
    },
  );

  it.each(["chatStream", "chatWithTools"] as const)(
    "%s：只思考没出正文就到上限，给出原因",
    async (m) => {
      const r = await runStream(
        [{ type: "message_delta", delta: { stop_reason: "max_tokens" } }],
        m,
      );
      expect(r.completed).toBeUndefined();
      expect(r.error?.message).toContain("输出长度上限");
    },
  );

  it("正文写到一半到上限：照常完成", async () => {
    const r = await runStream(
      [
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "半句" } },
        { type: "message_delta", delta: { stop_reason: "max_tokens" } },
      ],
      "chatStream",
    );
    expect(r.completed).toBe("半句");
    expect(r.error).toBeUndefined();
  });

  it.each(["chatStream", "chatWithTools"] as const)(
    "%s：流中途的 error 事件当作错误",
    async (m) => {
      const r = await runStream(
        [
          { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "半句" } },
          { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
        ],
        m,
      );
      expect(r.error?.message).toBe("overloaded_error: Overloaded");
      expect(r.completed).toBeUndefined();
    },
  );

  it("工具调用仍能解析；调用工具后到上限不算“没出正文”", async () => {
    const r = await runStream(
      [
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "tool_use", id: "tu_1", name: "read_file" },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "input_json_delta", partial_json: '{"path":"a.ts"}' },
        },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "tool_use" } },
      ],
      "chatWithTools",
    );
    expect(r.toolCalls).toEqual([{ id: "tu_1", name: "read_file", arguments: { path: "a.ts" } }]);
    expect(r.error).toBeUndefined();
  });
});

describe("ClaudeProvider 非流式响应", () => {
  it("思考块在前时取正文", async () => {
    const r = await runChat({
      content: [
        { type: "thinking", thinking: "", signature: "abc" },
        { type: "text", text: "你好" },
      ],
      stop_reason: "end_turn",
    });
    expect(r.text).toBe("你好");
  });

  it("拒答抛 RefusalError", async () => {
    await expect(runChat({ content: [], stop_reason: "refusal" })).rejects.toMatchObject({
      name: "RefusalError",
    });
  });

  it("只思考没出正文就到上限：抛出带原因的错误", async () => {
    await expect(
      runChat({
        content: [{ type: "thinking", thinking: "", signature: "a" }],
        stop_reason: "max_tokens",
      }),
    ).rejects.toThrow("输出长度上限");
  });
});

describe("ClaudeProvider 不把空回复和被截断的工具调用当成正常完成", () => {
  it.each(["chatStream", "chatWithTools"] as const)(
    "%s：200 却不是事件流（中转站返回 JSON 报错）→ 报错并带上原文",
    async (method) => {
      const out = await runRaw(
        ['{"error":{"message":"无效的令牌","type":"new_api_error"}}'],
        method,
      );
      expect(out.completed).toBeUndefined();
      expect(out.error?.message).toContain("无效的令牌");
    },
  );

  it.each(["chatStream", "chatWithTools"] as const)(
    "%s：流正常结束却没有结束原因也没有任何内容 → 报错",
    async (method) => {
      const out = await runStream([{ type: "message_start", message: { id: "m1" } }], method);
      expect(out.completed).toBeUndefined();
      expect(out.error?.message).toContain("没有返回任何内容");
    },
  );

  it("正常结束（end_turn）但正文为空：照常完成，不当作错误", async () => {
    const out = await runStream(
      [{ type: "message_delta", delta: { stop_reason: "end_turn" } }],
      "chatWithTools",
    );
    expect(out.error).toBeUndefined();
    expect(out.completed).toBe("");
  });

  it("先出了正文、工具调用写到一半到上限（内容块没结束）→ 报错，不执行、不当作完成", async () => {
    const out = await runStream(
      [
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "我来写文件" },
        },
        { type: "content_block_stop", index: 0 },
        {
          type: "content_block_start",
          index: 1,
          content_block: { type: "tool_use", id: "t1", name: "read_file", input: {} },
        },
        {
          type: "content_block_delta",
          index: 1,
          delta: { type: "input_json_delta", partial_json: '{"path":"/a' },
        },
        { type: "message_delta", delta: { stop_reason: "max_tokens" } },
      ],
      "chatWithTools",
    );
    expect(out.completed).toBeUndefined();
    expect(out.toolCalls).toEqual([]);
    expect(out.error?.message).toContain("工具调用被截断");
  });

  it("工具调用的参数 JSON 不完整（内容块已结束）且到上限 → 同样报错", async () => {
    const out = await runStream(
      [
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "tool_use", id: "t1", name: "read_file", input: {} },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "input_json_delta", partial_json: '{"path":"/a' },
        },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "max_tokens" } },
      ],
      "chatWithTools",
    );
    expect(out.completed).toBeUndefined();
    expect(out.toolCalls).toEqual([]);
    expect(out.error?.message).toContain("工具调用被截断");
  });

  it("非流式：没有结束原因也没有内容 → 抛错", async () => {
    await expect(runChat({ content: [] })).rejects.toThrow("没有返回任何内容");
  });
});

describe("ClaudeProvider 拒答类别", () => {
  it("流式：把 stop_details.category 写进报错", async () => {
    const out = await runStream(
      [
        {
          type: "message_delta",
          delta: { stop_reason: "refusal", stop_details: { category: "reasoning_extraction" } },
        },
      ],
      "chatStream",
    );
    expect(out.error?.name).toBe("RefusalError");
    expect(out.error?.message).toContain("reasoning_extraction");
  });

  it("非流式：同样", async () => {
    await expect(
      runChat({ content: [], stop_reason: "refusal", stop_details: { category: "cyber" } }),
    ).rejects.toThrow("cyber");
  });

  it("没有类别时只说拒绝回答", async () => {
    const out = await runStream(
      [{ type: "message_delta", delta: { stop_reason: "refusal" } }],
      "chatStream",
    );
    expect(out.error?.message).toBe("模型拒绝回答这个请求");
  });
});

it.each(["end_turn", "max_tokens", "tool_use", undefined, "broken"])(
  "严格审核要求完整的纯文本流 %s",
  async (reason) => {
    const provider = newProvider();
    const res = fakeResponse();
    vi.spyOn(provider as unknown as Requester, "request").mockResolvedValue({ stream: res });
    const onComplete = vi.fn(),
      onIncomplete = vi.fn();
    await provider.chatStream(messages, {
      onToken: vi.fn(),
      onComplete,
      onIncomplete,
      onError: vi.fn(),
    });
    const emit = (event: unknown): void => {
      res.emit("data", Buffer.from("data: " + JSON.stringify(event) + "\n\n"));
    };
    emit({
      type: "content_block_delta",
      delta: { type: "text_delta", text: '{"decision":"approve","reason":"within_scope"}' },
    });
    if (reason === "broken") res.emit("data", Buffer.from('data: {"type":\n\n'));
    if (reason)
      emit({
        type: "message_delta",
        delta: { stop_reason: reason === "broken" ? "end_turn" : reason },
      });
    res.emit("end");
    expect(onComplete).toHaveBeenCalledTimes(reason === "end_turn" ? 1 : 0);
    expect(onIncomplete).toHaveBeenCalledTimes(reason === "end_turn" ? 0 : 1);
  },
);
