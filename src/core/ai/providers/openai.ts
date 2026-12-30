import { randomUUID } from "node:crypto";
import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { BaseAIProvider } from "./base";
import { MODEL_CATALOG, getModel } from "../../../shared/models/catalog";
import { streamResponses } from "./responses";
import { imageUrls, previousRound, rememberRound, finishRounds, parseCalls } from "./tool-rounds";
import { familyFor } from "../../../shared/models/providers";
import { replyEndError } from "./reply-end";
import type {
  ChatMessage,
  StreamCallbacks,
  ModelInfo,
  AIProviderConfig,
  ToolSchema,
  ToolCallbacks,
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
function chatMessages(messages: ChatMessage[], target?: string): ChatCompletionMessageParam[] {
  const result: ChatCompletionMessageParam[] = [];
  for (const m of messages) {
    if (m.role === "tool") {
      if (!target) continue;
      if (!m.toolCallId) throw new Error("工具结果缺少 ID");
      result.push({ role: "tool", content: m.content, tool_call_id: m.toolCallId });
    } else if (m.role === "assistant" && target && m.toolCalls?.length) {
      const prev = previousRound(target, m);
      result.push(
        prev?.protocol === "chat"
          ? prev.message
          : {
              role: "assistant",
              content: m.content || null,
              tool_calls: m.toolCalls.map((c) => ({
                id: c.id,
                type: "function",
                function: { name: c.name, arguments: JSON.stringify(c.arguments) },
              })),
            },
      );
    } else if (m.images?.length) {
      result.push({
        role: "user",
        content: [
          { type: "text", text: m.content },
          ...imageUrls(m).map((url) => ({ type: "image_url" as const, image_url: { url } })),
        ],
      });
    } else result.push({ role: m.role, content: m.content });
  }
  return result;
}

type GoogleExtra = { google?: { thought_signature?: string } };
interface GeminiCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
  extra_content?: GoogleExtra;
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
  private readonly instanceId = randomUUID();

  constructor(
    config: AIProviderConfig,
    private readonly routeId?: string,
  ) {
    super(config);
    this.client = new DirectOpenAI({
      maxRetries: 0,
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
    });
  }

  private validateImages(messages: ChatMessage[]): void {
    const entry = getModel(this.getModel());
    if (
      messages.some((m) => m.images?.length) &&
      (entry?.family === "claude" || !entry?.capabilities.vision)
    )
      throw new Error("当前模型不支持图片输入");
  }

  private outputLimit(): { max_tokens: number } | { max_completion_tokens: number } {
    const family = familyFor(this.getModel());
    return family === "deepseek" || family === "gemini"
      ? { max_tokens: this.getMaxTokens() }
      : { max_completion_tokens: this.getMaxTokens() };
  }

  async chat(messages: ChatMessage[]): Promise<string> {
    this.validateImages(messages);
    const response = await this.client.chat.completions.create({
      model: this.getModel(),
      ...this.outputLimit(),
      messages: chatMessages(messages),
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
      this.validateImages(messages);
      const stream = await this.client.chat.completions.create(
        {
          model: this.getModel(),
          ...this.outputLimit(),
          stream: true,
          messages: chatMessages(messages),
        },
        { signal: callbacks.signal },
      );
      let finishReason: string | null | undefined;
      let refusal = "";
      let invalidTextStream = false;
      for await (const chunk of stream) {
        const choice = chunk.choices[0];
        if (
          chunk.choices.length > 1 ||
          choice?.delta?.tool_calls?.length ||
          choice?.delta?.function_call
        )
          invalidTextStream = true;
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
      if (callbacks.onIncomplete && (invalidTextStream || finishReason !== "stop")) {
        callbacks.onIncomplete();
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
    const model = this.getModel();
    const target = JSON.stringify([this.routeId ?? this.instanceId, this.config.baseUrl, model]);
    let continuing = false;
    try {
      this.validateImages(messages);
      const family = familyFor(model);
      if (family === "gpt" || family === "deepseek") {
        continuing = await streamResponses(
          this.client,
          model,
          target,
          this.getMaxTokens(),
          messages,
          tools,
          callbacks,
        );
      } else if (family === "gemini") {
        continuing = await this.geminiTools(messages, tools, callbacks, target);
      } else throw new Error("此接口不支持当前模型的工具调用");
    } catch (error) {
      callbacks.onError(error as Error);
    } finally {
      if (!continuing) finishRounds(target, messages);
    }
  }

  private async geminiTools(
    messages: ChatMessage[],
    tools: ToolSchema[],
    cb: ToolCallbacks,
    target: string,
  ): Promise<boolean> {
    const stream = await this.client.chat.completions.create(
      {
        model: this.getModel(),
        ...this.outputLimit(),
        stream: true,
        messages: chatMessages(messages, target),
        tools: tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.parameters },
        })),
      },
      { signal: cb.signal },
    );
    const parts = new Map<number, GeminiCall>();
    let text = "",
      refusal = "",
      finish: string | null | undefined;
    let extra: GoogleExtra | undefined;
    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (!choice) continue;
      const delta = choice.delta;
      if (delta?.content) {
        text += delta.content;
        cb.onToken(delta.content);
      }
      if (delta?.refusal) refusal += delta.refusal;
      if (choice.finish_reason) finish = choice.finish_reason;
      // Google 的兼容接口可能在消息或具体函数调用上携带签名，按原位置回传。
      extra = (delta as { extra_content?: GoogleExtra })?.extra_content ?? extra;
      for (const fragment of delta?.tool_calls ?? []) {
        const part: GeminiCall = parts.get(fragment.index) ?? {
          id: "",
          type: "function",
          function: { name: "", arguments: "" },
        };
        if (fragment.id) part.id = fragment.id;
        if (fragment.function?.name) part.function.name = fragment.function.name;
        part.function.arguments += fragment.function?.arguments ?? "";
        const signature = (fragment as { extra_content?: GoogleExtra }).extra_content;
        if (signature) part.extra_content = signature;
        parts.set(fragment.index, part);
      }
    }
    cb.signal?.throwIfAborted();
    const error = openaiEndError({ finishReason: finish, refusal, hasText: !!text });
    if (error) throw error;
    if (refusal || (finish !== "stop" && finish !== "tool_calls"))
      throw new Error("模型响应未完成");
    const tool_calls = [...parts].sort(([a], [b]) => a - b).map(([, part]) => part);
    if (!parts.size && (finish === "tool_calls" || !text)) throw new Error("工具调用或正文缺失");
    const calls = parseCalls(
      tool_calls.map((c) => ({ id: c.id, name: c.function.name, args: c.function.arguments })),
      tools,
    );
    if (calls.length) {
      rememberRound(target, calls, {
        protocol: "chat",
        message: {
          role: "assistant",
          content: text || null,
          tool_calls,
          ...(extra ? { extra_content: extra } : {}),
        },
      });
      cb.onToolCall(calls);
    }
    cb.onComplete(text);
    return !!calls.length;
  }
}
