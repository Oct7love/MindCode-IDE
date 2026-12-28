import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { BaseAIProvider } from "./base";
import { MODEL_CATALOG } from "../../../shared/models/catalog";
import { familyFor } from "../../../shared/models/providers";
import { replyEndError } from "./reply-end";
import type {
  ChatMessage,
  StreamCallbacks,
  ModelInfo,
  AIProviderConfig,
  ToolSchema,
  ToolCallbacks,
  ToolCallInfo,
} from "@shared/types/ai";

/** 把 Chat Completions 的结束信息翻译给统一的结束检查（见 reply-end.ts） */
function openaiEndError(end: {
  finishReason?: string | null;
  refusal?: string | null;
  hasText: boolean;
}): Error | null {
  return replyEndError({
    // 拒答文本走 refusal 字段、不进 content；被内容过滤拦下时 finish_reason 是 content_filter
    refused: (!end.hasText && !!end.refusal) || end.finishReason === "content_filter",
    hitLimit: end.finishReason === "length",
    finished: end.finishReason != null,
    hasText: end.hasText,
    toolCalls: 0,
  });
}

// SDK 的底层 fetch 默认跟随跳转。带密钥的请求只能访问已保存的目标。
class DirectOpenAI extends OpenAI {
  protected override async prepareRequest(request: { redirect?: string }): Promise<void> {
    request.redirect = "error";
  }
}
export class OpenAIProvider extends BaseAIProvider {
  name = "openai" as const;
  displayName = "OpenAI";
  models: ModelInfo[] = MODEL_CATALOG.filter((m) => m.family === "gpt").map((m) => ({
    id: m.id,
    name: m.label,
    contextWindow: m.contextWindow,
    inputPrice: 0,
    outputPrice: 0,
  }));
  private client: OpenAI;

  constructor(config: AIProviderConfig) {
    super(config);
    this.client = new DirectOpenAI({
      maxRetries: 0,
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
    });
  }

  private outputLimit(): { max_tokens: number } | { max_completion_tokens: number } {
    const family = familyFor(this.getModel());
    return family === "deepseek" || family === "gemini"
      ? { max_tokens: this.getMaxTokens() }
      : { max_completion_tokens: this.getMaxTokens() };
  }

  async chat(messages: ChatMessage[]): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.getModel(),
      ...this.outputLimit(),
      messages: messages
        .filter((m) => m.role !== "tool")
        .map((m) => ({
          role: m.role as "system" | "user" | "assistant",
          content: m.content,
        })) as ChatCompletionMessageParam[],
    });
    const choice = response.choices[0];
    const text = choice?.message?.content || "";
    const endError = openaiEndError({
      finishReason: choice?.finish_reason,
      refusal: choice?.message?.refusal,
      hasText: text !== "",
    });
    if (endError) throw endError;
    return text;
  }

  async chatStream(messages: ChatMessage[], callbacks: StreamCallbacks): Promise<void> {
    let fullText = "";
    try {
      const stream = await this.client.chat.completions.create(
        {
          model: this.getModel(),
          ...this.outputLimit(),
          stream: true,
          messages: messages
            .filter((m) => m.role !== "tool")
            .map((m) => ({
              role: m.role as "system" | "user" | "assistant",
              content: m.content,
            })) as ChatCompletionMessageParam[],
        },
        { signal: callbacks.signal },
      );
      let finishReason: string | null | undefined;
      let refusal = "";
      for await (const chunk of stream) {
        const choice = chunk.choices[0];
        const token = choice?.delta?.content || "";
        if (token) {
          fullText += token;
          callbacks.onToken(token);
        }
        if (choice?.delta?.refusal) refusal += choice.delta.refusal;
        if (choice?.finish_reason) finishReason = choice.finish_reason;
      }
      const endError = openaiEndError({ finishReason, refusal, hasText: fullText !== "" });
      if (endError) {
        callbacks.onError(endError);
        return;
      }
      callbacks.onComplete(fullText);
    } catch (error) {
      callbacks.onError(error as Error);
    }
  }

  async chatWithTools(
    messages: ChatMessage[],
    tools: ToolSchema[],
    callbacks: ToolCallbacks,
  ): Promise<void> {
    // 支持工具调用
    let fullText = "";
    const toolCalls: ToolCallInfo[] = [];
    try {
      const openaiTools = tools.map((t) => ({
        type: "function" as const,
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
      const openaiMsgs: Array<{
        role: string;
        content: string | null;
        tool_call_id?: string;
        tool_calls?: Array<{
          id: string;
          type: "function";
          function: { name: string; arguments: string };
        }>;
      }> = [];
      for (const m of messages) {
        // 保持消息顺序
        if (m.role === "tool") {
          openaiMsgs.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
        } else if (m.toolCalls?.length) {
          openaiMsgs.push({
            role: "assistant",
            content: m.content || null,
            tool_calls: m.toolCalls.map((tc) => ({
              id: tc.id,
              type: "function" as const,
              function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
            })),
          });
        } else {
          openaiMsgs.push({ role: m.role, content: m.content });
        }
      }
      const stream = await this.client.chat.completions.create(
        {
          model: this.getModel(),
          ...this.outputLimit(),
          stream: true,
          messages: openaiMsgs as ChatCompletionMessageParam[],
          tools: openaiTools,
        },
        { signal: callbacks.signal },
      );
      const toolCallMap = new Map<number, { id: string; name: string; args: string }>();
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta;
        if (delta?.content) {
          fullText += delta.content;
          callbacks.onToken(delta.content);
        }
        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            if (!toolCallMap.has(tc.index))
              toolCallMap.set(tc.index, {
                id: tc.id || "",
                name: tc.function?.name || "",
                args: "",
              });
            const existing = toolCallMap.get(tc.index)!;
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.name = tc.function.name;
            if (tc.function?.arguments) existing.args += tc.function.arguments;
          }
        }
      }
      for (const [, tc] of toolCallMap) {
        try {
          toolCalls.push({ id: tc.id, name: tc.name, arguments: JSON.parse(tc.args || "{}") });
        } catch {
          /* JSON 解析忽略不完整数据 */
        }
      }
      if (toolCalls.length > 0 && callbacks.onToolCall) callbacks.onToolCall(toolCalls);
      callbacks.onComplete(fullText);
    } catch (error) {
      callbacks.onError(error as Error);
    }
  }
}
