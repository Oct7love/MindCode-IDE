/**
 * AI IPC Handlers
 *
 * 处理 AI 聊天、流式对话、代码补全等 AI 相关的 IPC 请求。
 * 使用 LLM 客户端统一管理多个 AI Provider。
 */
import { ClaudeProvider } from "../../core/ai/providers/claude";
import { OpenAIProvider } from "../../core/ai/providers/openai";
import { providers, registerProviders } from "./provider-handlers";
import { providerOptions } from "../../shared/models/providers";
import { LLMClient, classifyError, getUserFriendlyError } from "../../core/ai/llm-client";
import type { LLMError } from "../../core/ai/llm-client";

import { StreamBuffer } from "../../core/ai/request-optimizer";
import { getRequestPipeline } from "../../core/ai/request-pipeline";
import {
  generateCompletionMessages,
  cleanCompletionOutput,
  truncateCompletion,
} from "../../core/ai/completion-prompt";
import { buildCompletionContext } from "../../core/ai/completion-context";
import { DEFAULT_COMPLETION_REQUEST_CONFIG } from "../../core/ai/completion-config";
import { completionCache as perfCompletionCache } from "../../core/performance";
import type { AIProvider } from "../../shared/types/ai";
import { DEFAULT_FAST_MODEL, isInlineCompletionAvailable } from "../../shared/models/catalog";
import type { IPCContext } from "./types";
import { validateSender } from "./types";
import {
  abortAllStreamSessions,
  cancelStreamSession,
  finishStreamSession,
  startStreamSession,
} from "./ai-stream-sessions";
import { sendToRenderer, typedHandle, typedOn } from "./_typed";

export { abortAllStreamSessions };

/** AI 并发请求限制 */
const AI_MAX_CONCURRENT = 2;

/** 流式缓冲区间隔（ms） */
const STREAM_BUFFER_INTERVAL_MS = 16;

/** 补全缓存 TTL（ms） */
const _COMPLETION_CACHE_TTL_MS = 30000;

/** 补全上下文回溯行数 */
const COMPLETION_CONTEXT_LINES = 5;

/** 补全缓存 key 最大长度 */
const CACHE_KEY_SUFFIX_LENGTH = 200;

/** 补全结果截断参数 */
const COMPLETION_MAX_LINES = 20;
const COMPLETION_MAX_CHARS = 2000;

/** 行内补全不开放时返回给渲染进程的说明 */
const COMPLETION_DISABLED_MESSAGE = "行内补全暂未开放";

// 初始化请求管道
const aiPipeline = getRequestPipeline();
aiPipeline.setMaxConcurrent(AI_MAX_CONCURRENT);

function getProviderForModel(ref: string): AIProvider {
  const { option, apiKey, provider } = providers().resolve(ref);
  const config = { apiKey, baseUrl: provider.baseUrl, model: option.model };
  return provider.format === "anthropic"
    ? new ClaudeProvider(config)
    : new OpenAIProvider(config, ref);
}
const client = new LLMClient(new Map(), {
  create: getProviderForModel,
  tools: (ref) => !!providers().describe(ref)?.toolCapable,
  configured: () => {
    const options = providerOptions(providers().list());
    return {
      claude: options.some((m) => m.family === "claude"),
      gpt: options.some((m) => m.family === "gpt"),
      deepseek: options.some((m) => m.family === "deepseek"),
      gemini: options.some((m) => m.family === "gemini"),
    };
  },
});

/**
 * 给页面报错时对原始错误的分类。用户点停止时主进程不向页面发任何东西，
 * 所以能走到这里就说明用户没有取消：连接中途断开（Node 报 "aborted"）要算网络错误。
 */
function classifyForRenderer(error: unknown): LLMError {
  return classifyError(error, { aborted: false });
}

/** 发给渲染进程的报错文本：写明供应商和模型，Key 打码 */
function friendlyError(error: unknown, model: string): string {
  const classified =
    typeof error === "object" && error !== null && "type" in error && "retryable" in error
      ? (error as LLMError)
      : classifyForRenderer(error);
  const option = providers().describe(model);
  if (!option) return "供应商已变更或不可用，请重新选择模型";
  // 不将上游返回的未知响应或认证信息透传给页面。
  const clean = { ...classified };
  if (clean.type === "unknown") clean.message = "请求失败，请检查供应商配置、所选模型和密钥存储";
  if (clean.type === "refusal") clean.message = "模型拒绝回答这个请求";
  return getUserFriendlyError(clean, { model: option.model, provider: option.provider });
}

export function registerAIHandlers(ctx: IPCContext): void {
  registerProviders(ctx);
  // AI 聊天（非流式）
  typedHandle("ai-chat", async (_event, { model, messages }) => {
    if (!validateSender(_event, ctx)) return { success: false };
    const result = await aiPipeline.add(() => client.chat({ model, messages }), 1);
    if (result.success) {
      return {
        success: true,
        data: result.data,
        model: result.model,
      };
    }
    return {
      success: false,
      error: friendlyError(result.error, model),
      errorType: result.error?.type,
    };
  });

  // AI 聊天（流式）
  typedOn("ai-chat-stream", async (event, { model, messages, requestId }) => {
    if (!validateSender(event, ctx)) return;
    const session = startStreamSession(requestId);
    const buffer = new StreamBuffer((text) => {
      if (!session.cancelled) {
        sendToRenderer(event.sender, "ai-stream-token", { requestId, token: text });
      }
    }, STREAM_BUFFER_INTERVAL_MS);
    session.buffer = buffer;

    aiPipeline
      .add(
        () =>
          client.chatStream(
            { model, messages, signal: session.abort.signal },
            {
              onToken: (token) => {
                if (session.cancelled) return;
                buffer.push(token);
              },
              onComplete: (fullText, meta) => {
                buffer.destroy();
                finishStreamSession(requestId);
                if (!session.cancelled) {
                  sendToRenderer(event.sender, "ai-stream-complete", {
                    requestId,
                    fullText,
                    model: meta.model,
                  });
                }
              },
              onError: (error) => {
                buffer.destroy();
                finishStreamSession(requestId);
                if (!session.cancelled) {
                  sendToRenderer(event.sender, "ai-stream-error", {
                    requestId,
                    error: friendlyError(error, model),
                    errorType: error.type,
                  });
                }
              },
            },
          ),
        2, // 流式请求高优先级
      )
      .catch((e) => {
        buffer.destroy();
        finishStreamSession(requestId);
        if (!session.cancelled) {
          sendToRenderer(event.sender, "ai-stream-error", {
            requestId,
            error: friendlyError(e, model),
            errorType: classifyForRenderer(e).type,
          });
        }
      });
  });

  // AI 聊天（流式 + 工具调用）
  typedOn("ai-chat-stream-with-tools", async (event, { model, messages, tools, requestId }) => {
    if (!validateSender(event, ctx)) return;
    const session = startStreamSession(requestId);
    const buffer = new StreamBuffer((text) => {
      if (!session.cancelled) {
        sendToRenderer(event.sender, "ai-stream-token", { requestId, token: text });
      }
    }, STREAM_BUFFER_INTERVAL_MS);
    session.buffer = buffer;

    try {
      await client.chatStream(
        { model, messages, tools, signal: session.abort.signal },
        {
          onToken: (token) => {
            if (session.cancelled) return;
            buffer.push(token);
          },
          onToolCall: (calls) => {
            if (!session.cancelled) {
              sendToRenderer(event.sender, "ai-stream-tool-call", { requestId, toolCalls: calls });
            }
          },
          onComplete: (fullText, meta) => {
            buffer.destroy();
            finishStreamSession(requestId);
            if (!session.cancelled) {
              sendToRenderer(event.sender, "ai-stream-complete", {
                requestId,
                fullText,
                model: meta.model,
              });
            }
          },
          onError: (error) => {
            buffer.destroy();
            finishStreamSession(requestId);
            if (!session.cancelled) {
              sendToRenderer(event.sender, "ai-stream-error", {
                requestId,
                error: friendlyError(error, model),
                errorType: error.type,
              });
            }
          },
        },
      );
    } catch (e) {
      buffer.destroy();
      finishStreamSession(requestId);
      if (!session.cancelled) {
        sendToRenderer(event.sender, "ai-stream-error", {
          requestId,
          error: friendlyError(e, model),
          errorType: classifyForRenderer(e).type,
        });
      }
    }
  });

  // LLM 状态查询
  typedHandle("ai-stats", () => client.getStats());

  // AI 流式请求取消
  typedOn("ai-stream-cancel", (event, { requestId }) => {
    if (!validateSender(event, ctx)) return;
    cancelStreamSession(requestId);
  });

  // 代码补全
  typedHandle("ai:completion", async (_event, request) => {
    if (!isInlineCompletionAvailable()) {
      return { success: false, error: COMPLETION_DISABLED_MESSAGE };
    }
    const { filePath, code, cursorLine, cursorColumn, model = DEFAULT_FAST_MODEL } = request;
    const _start = Date.now();

    // 生成缓存 key
    const prefix = code
      .split("\n")
      .slice(Math.max(0, cursorLine - COMPLETION_CONTEXT_LINES), cursorLine)
      .join("\n");
    const cacheKey = `${model}:${filePath}:${cursorLine}:${prefix.slice(-CACHE_KEY_SUFFIX_LENGTH)}`;

    // 检查缓存
    const cached = perfCompletionCache.get(cacheKey);
    if (cached) {
      return { success: true, data: cached, cached: true };
    }

    try {
      const context = await buildCompletionContext(filePath, code, cursorLine, cursorColumn, {
        maxPrefixLines: DEFAULT_COMPLETION_REQUEST_CONFIG.maxPrefixLines,
        maxSuffixLines: DEFAULT_COMPLETION_REQUEST_CONFIG.maxSuffixLines,
      });

      const messages = generateCompletionMessages(context, {
        useFIM: true,
        includeSymbols: true,
        includeDiagnostics: false,
        includeRelatedSnippets: true,
        includeStyleHints: true,
      });

      const provider = getProviderForModel(model);
      const response = await provider.chat(messages);
      const cleaned = cleanCompletionOutput(response);
      const result = truncateCompletion(cleaned, COMPLETION_MAX_LINES, COMPLETION_MAX_CHARS);
      perfCompletionCache.set(cacheKey, result);
      return { success: true, data: result, cached: false };
    } catch (error: unknown) {
      return { success: false, error: (error as Error)?.message || "Completion failed" };
    }
  });

  // 流式代码补全
  typedOn("ai:completion-stream", async (event, request) => {
    if (!validateSender(event, ctx)) return;
    if (!isInlineCompletionAvailable()) {
      sendToRenderer(event.sender, "ai:completion-stream-error", {
        requestId: request.requestId,
        error: COMPLETION_DISABLED_MESSAGE,
      });
      return;
    }
    const {
      filePath,
      code,
      cursorLine,
      cursorColumn,
      model = DEFAULT_FAST_MODEL,
      requestId,
    } = request;

    // 检查缓存
    const prefix = code
      .split("\n")
      .slice(Math.max(0, cursorLine - COMPLETION_CONTEXT_LINES), cursorLine)
      .join("\n");
    const cacheKey = `${model}:${filePath}:${cursorLine}:${prefix.slice(-CACHE_KEY_SUFFIX_LENGTH)}`;
    const cached = perfCompletionCache.get(cacheKey);
    if (cached) {
      sendToRenderer(event.sender, "ai:completion-stream-token", { requestId, token: cached });
      sendToRenderer(event.sender, "ai:completion-stream-done", {
        requestId,
        fullText: cached,
        cached: true,
      });
      return;
    }

    let session: ReturnType<typeof startStreamSession> | undefined;
    try {
      const context = await buildCompletionContext(filePath, code, cursorLine, cursorColumn, {
        maxPrefixLines: DEFAULT_COMPLETION_REQUEST_CONFIG.maxPrefixLines,
        maxSuffixLines: DEFAULT_COMPLETION_REQUEST_CONFIG.maxSuffixLines,
      });
      // 构建上下文期间窗口可能已关闭：此时 abortAllStreamSessions 已执行过，不要再发起请求
      if (event.sender.isDestroyed()) return;

      const messages = generateCompletionMessages(context, {
        useFIM: true,
        includeSymbols: true,
        includeDiagnostics: false,
        includeRelatedSnippets: true,
        includeStyleHints: true,
      });

      const provider = getProviderForModel(model);
      let fullText = "";

      // 登记为流会话：关窗/退出时 abortAllStreamSessions 会中止底层请求，不再后台耗 token
      session = startStreamSession(requestId);
      const current = session;
      const buffer = new StreamBuffer((chunk: string) => {
        if (current.cancelled) return;
        sendToRenderer(event.sender, "ai:completion-stream-token", { requestId, token: chunk });
      }, STREAM_BUFFER_INTERVAL_MS);
      current.buffer = buffer;

      await provider.chatStream(messages, {
        signal: current.abort.signal,
        onToken: (token: string) => {
          if (current.cancelled) return;
          fullText += token;
          buffer.push(token);
        },
        onComplete: () => {
          buffer.flush();
          buffer.destroy();
          finishStreamSession(requestId);
          if (current.cancelled) return;
          const cleaned = cleanCompletionOutput(fullText);
          const result = truncateCompletion(cleaned, COMPLETION_MAX_LINES, COMPLETION_MAX_CHARS);
          perfCompletionCache.set(cacheKey, result);
          sendToRenderer(event.sender, "ai:completion-stream-done", {
            requestId,
            fullText: result,
            cached: false,
          });
        },
        onError: (err: Error) => {
          buffer.destroy();
          finishStreamSession(requestId);
          if (current.cancelled) return;
          sendToRenderer(event.sender, "ai:completion-stream-error", {
            requestId,
            error: err?.message || "Stream failed",
          });
        },
      });
    } catch (e: unknown) {
      if (session) finishStreamSession(requestId);
      if (session?.cancelled) return;
      sendToRenderer(event.sender, "ai:completion-stream-error", {
        requestId,
        error: e instanceof Error ? e.message : "Completion stream failed",
      });
    }
  });
}
