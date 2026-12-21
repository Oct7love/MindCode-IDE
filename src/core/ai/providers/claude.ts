import { BaseAIProvider } from "./base";
import type {
  ChatMessage,
  StreamCallbacks,
  ModelInfo,
  AIProviderConfig,
  ToolSchema,
  ToolCallbacks,
  ToolCallInfo,
} from "@shared/types/ai";
import { DEFAULT_BASE_URLS } from "../config";
import { MODEL_CATALOG } from "../../../shared/models/catalog";
import { LLM_ERROR_NAMES, namedError } from "../llm-client";
import * as http from "http";
import * as https from "https";

/** 响应体最大字节数 (10MB) */
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

/** 流式无数据超时 (30s) */
const STREAM_IDLE_TIMEOUT_MS = 30000;

/**
 * 按结束原因判断这次响应是否应当作错误（正常返回 null）。
 * - refusal：HTTP 200、正文为空，不能显示成空回复。
 * - max_tokens 且没有任何输出：5.x 的思考 token 计入上限，可能只思考、不出正文。
 */
function stopReasonError(stopReason: string | undefined, hasOutput: boolean): Error | null {
  if (stopReason === "refusal") return namedError(LLM_ERROR_NAMES.refusal, "模型拒绝回答这个请求");
  if (stopReason === "max_tokens" && !hasOutput)
    return new Error("模型在思考阶段就用完了输出长度上限，没有产生回答");
  return null;
}

/** 流里的 error 事件（如 overloaded_error）：HTTP 已经是 200，只能从事件里得知 */
function streamEventError(parsed: {
  type?: string;
  error?: { type?: string; message?: string };
}): Error | null {
  if (parsed.type !== "error") return null;
  return new Error(`${parsed.error?.type || "error"}: ${parsed.error?.message || "stream error"}`);
}

export class ClaudeProvider extends BaseAIProvider {
  name = "claude" as const;
  displayName = "Claude (Anthropic)";

  models: ModelInfo[] = MODEL_CATALOG.filter((m) => m.family === "claude").map((m) => ({
    id: m.id,
    name: m.label,
    contextWindow: m.contextWindow,
    inputPrice: 0,
    outputPrice: 0,
  }));

  private apiKey: string;
  private baseUrl: string;

  constructor(config: AIProviderConfig) {
    super(config);
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl || DEFAULT_BASE_URLS.claude;
  }

  private request(
    body: string,
    stream: boolean,
    signal?: AbortSignal,
  ): Promise<{
    data?: { content?: Array<{ type: string; text?: string }>; stop_reason?: string };
    stream?: http.IncomingMessage;
    error?: string;
  }> {
    return new Promise((resolve) => {
      // Anthropic 原生 API 端点
      const url = new URL(`${this.baseUrl}/v1/messages`);
      const isHttps = url.protocol === "https:";
      const lib = isHttps ? https : http;

      const options = {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: url.pathname,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
          Authorization: `Bearer ${this.apiKey}`,
          "anthropic-version": "2023-06-01",
          "Content-Length": Buffer.byteLength(body),
        },
      };

      const req = lib.request(options, (res) => {
        if (stream) {
          if (res.statusCode !== 200) {
            let errorData = "";
            res.on("data", (chunk) => (errorData += chunk));
            res.on("end", () => resolve({ error: `API Error ${res.statusCode}: ${errorData}` }));
          } else {
            resolve({ stream: res });
          }
        } else {
          let data = "";
          let totalBytes = 0;
          res.on("data", (chunk) => {
            totalBytes += chunk.length;
            if (totalBytes > MAX_RESPONSE_BYTES) {
              res.destroy(new Error("Response exceeded 10MB limit"));
              return;
            }
            data += chunk;
          });
          res.on("end", () => {
            if (res.statusCode !== 200) {
              resolve({ error: `API Error ${res.statusCode}: ${data}` });
            } else {
              try {
                resolve({ data: JSON.parse(data) });
              } catch {
                resolve({ error: `Parse error: ${data}` });
              }
            }
          });
        }
      });

      req.on("error", (e) => resolve({ error: e.message }));
      if (signal) {
        const onAbort = () => {
          req.destroy(Object.assign(new Error("aborted"), { name: "AbortError" }));
        };
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
        req.on("close", () => signal.removeEventListener("abort", onAbort));
      }
      req.write(body);
      req.end();
    });
  }

  async chat(messages: ChatMessage[]): Promise<string> {
    const systemMessage = messages.find((m) => m.role === "system");
    const chatMessages = messages.filter((m) => m.role !== "system");

    const body = JSON.stringify({
      model: this.getModel(),
      max_tokens: this.getMaxTokens(),
      system: systemMessage?.content,
      messages: chatMessages.map((m) => ({ role: m.role, content: m.content })),
    });

    const result = await this.request(body, false);
    if (result.error) throw new Error(result.error);

    const text = result.data?.content?.find((block) => block.type === "text")?.text || "";
    const stopError = stopReasonError(result.data?.stop_reason, text !== "");
    if (stopError) throw stopError;
    return text;
  }

  async chatStream(messages: ChatMessage[], callbacks: StreamCallbacks): Promise<void> {
    const systemMessage = messages.find((m) => m.role === "system");
    const chatMessages = messages.filter((m) => m.role !== "system");

    const body = JSON.stringify({
      model: this.getModel(),
      max_tokens: this.getMaxTokens(),
      stream: true,
      system: systemMessage?.content,
      messages: chatMessages.map((m) => ({ role: m.role, content: m.content })),
    });

    let fullText = "";
    let stopReason: string | undefined;

    try {
      const result = await this.request(body, true, callbacks.signal);
      if (result.error) {
        callbacks.onError(new Error(result.error));
        return;
      }

      const res = result.stream!;
      let buffer = "";
      let totalBytes = 0;

      // 流式空闲超时检测
      let idleTimer = setTimeout(() => {
        res.destroy(new Error("Stream idle timeout (30s no data)"));
      }, STREAM_IDLE_TIMEOUT_MS);

      res.on("data", (chunk: Buffer) => {
        // 重置空闲超时
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          res.destroy(new Error("Stream idle timeout (30s no data)"));
        }, STREAM_IDLE_TIMEOUT_MS);

        // 响应大小限制
        totalBytes += chunk.length;
        if (totalBytes > MAX_RESPONSE_BYTES) {
          res.destroy(new Error("Stream response exceeded 10MB limit"));
          return;
        }

        buffer += chunk.toString();
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6).trim();
            if (data === "[DONE]") continue;
            if (!data) continue;

            try {
              const parsed = JSON.parse(data);
              const eventError = streamEventError(parsed);
              if (eventError) {
                res.destroy(eventError);
                return;
              }
              if (parsed.type === "message_delta" && parsed.delta?.stop_reason)
                stopReason = parsed.delta.stop_reason;
              // Anthropic 流式格式；thinking 等其他内容块和增量一律忽略
              if (parsed.type === "content_block_delta" && parsed.delta?.type === "text_delta") {
                const token = parsed.delta.text;
                fullText += token;
                callbacks.onToken(token);
              }
            } catch {
              // 忽略解析错误
            }
          }
        }
      });

      res.on("end", () => {
        clearTimeout(idleTimer);
        const stopError = stopReasonError(stopReason, fullText !== "");
        if (stopError) {
          callbacks.onError(stopError);
          return;
        }
        callbacks.onComplete(fullText);
      });

      res.on("error", (e: Error) => {
        clearTimeout(idleTimer);
        callbacks.onError(e);
      });
    } catch (error) {
      callbacks.onError(error as Error);
    }
  }

  async chatWithTools(
    messages: ChatMessage[],
    tools: ToolSchema[],
    callbacks: ToolCallbacks,
  ): Promise<void> {
    // 支持工具调用的流式聊天
    const systemMessage = messages.find((m) => m.role === "system");
    const chatMessages: Array<{
      role: "user" | "assistant";
      content:
        | string
        | Array<{
            type: string;
            tool_use_id?: string;
            content?: string;
            id?: string;
            name?: string;
            input?: Record<string, unknown>;
          }>;
    }> = messages
      .filter((m) => m.role !== "system")
      .map((m) => {
        if (m.role === "tool")
          return {
            role: "user" as const,
            content: [{ type: "tool_result", tool_use_id: m.toolCallId, content: m.content }],
          };
        if (m.toolCalls?.length)
          return {
            role: "assistant" as const,
            content: m.toolCalls.map((tc) => ({
              type: "tool_use",
              id: tc.id,
              name: tc.name,
              input: tc.arguments,
            })),
          };
        return { role: m.role as "user" | "assistant", content: m.content };
      });
    const claudeTools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }));
    const body = JSON.stringify({
      model: this.getModel(),
      max_tokens: this.getMaxTokens(),
      stream: true,
      system: systemMessage?.content,
      messages: chatMessages,
      tools: claudeTools,
    });
    let fullText = "";
    let stopReason: string | undefined;
    const toolCalls: ToolCallInfo[] = [];
    let currentToolUse: { id: string; name: string; input: string } | null = null;
    try {
      const result = await this.request(body, true, callbacks.signal);
      if (result.error) {
        callbacks.onError(new Error(result.error));
        return;
      }
      const res = result.stream!;
      let buffer = "";
      let totalBytes = 0;
      let idleTimer = setTimeout(() => {
        res.destroy(new Error("Stream idle timeout (30s no data)"));
      }, STREAM_IDLE_TIMEOUT_MS);

      res.on("data", (chunk: Buffer) => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          res.destroy(new Error("Stream idle timeout (30s no data)"));
        }, STREAM_IDLE_TIMEOUT_MS);

        totalBytes += chunk.length;
        if (totalBytes > MAX_RESPONSE_BYTES) {
          res.destroy(new Error("Stream response exceeded 10MB limit"));
          return;
        }

        buffer += chunk.toString();
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const data = line.slice(6).trim();
          if (!data || data === "[DONE]") continue;
          try {
            const parsed = JSON.parse(data);
            const eventError = streamEventError(parsed);
            if (eventError) {
              res.destroy(eventError);
              return;
            }
            if (parsed.type === "message_delta" && parsed.delta?.stop_reason)
              stopReason = parsed.delta.stop_reason;
            if (
              parsed.type === "content_block_start" &&
              parsed.content_block?.type === "tool_use"
            ) {
              currentToolUse = {
                id: parsed.content_block.id,
                name: parsed.content_block.name,
                input: "",
              };
            } else if (parsed.type === "content_block_delta") {
              if (parsed.delta?.type === "text_delta") {
                fullText += parsed.delta.text;
                callbacks.onToken(parsed.delta.text);
              } else if (parsed.delta?.type === "input_json_delta" && currentToolUse) {
                currentToolUse.input += parsed.delta.partial_json || "";
              }
            } else if (parsed.type === "content_block_stop" && currentToolUse) {
              try {
                toolCalls.push({
                  id: currentToolUse.id,
                  name: currentToolUse.name,
                  arguments: JSON.parse(currentToolUse.input || "{}"),
                });
              } catch {
                /* JSON 解析忽略不完整数据 */
              }
              currentToolUse = null;
            }
          } catch {
            /* JSON 解析忽略不完整数据 */
          }
        }
      });
      res.on("end", () => {
        clearTimeout(idleTimer);
        const stopError = stopReasonError(stopReason, fullText !== "" || toolCalls.length > 0);
        if (stopError) {
          callbacks.onError(stopError);
          return;
        }
        if (toolCalls.length > 0 && callbacks.onToolCall) callbacks.onToolCall(toolCalls);
        callbacks.onComplete(fullText);
      });
      res.on("error", (e: Error) => {
        clearTimeout(idleTimer);
        callbacks.onError(e);
      });
    } catch (error) {
      callbacks.onError(error as Error);
    }
  }
}
