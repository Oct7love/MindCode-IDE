// LLM 客户端中间件 - 限流/重试/熔断（出错不换模型）
import { EventEmitter } from "events";
import type { ChatMessage, ToolSchema, ToolCallInfo, AIProvider } from "@shared/types/ai";
import {
  MODEL_CATALOG,
  PROVIDER_LABELS,
  PROVIDER_NAMES,
  familyOf,
  getModel,
} from "../../shared/models/catalog";
import type { ModelFamily } from "../../shared/models/catalog";

// === 配置 ===
export const LLM_CONFIG = {
  MAX_CONCURRENCY_PER_MODEL: 3, // 每模型最大并发
  MAX_QUEUE_LENGTH: 15, // 最大排队长度
  RETRY_MAX: 2, // 最大重试次数 (减少以加快失败反馈)
  RETRY_BASE_MS: 500, // 重试基础延迟 (减少等待)
  RETRY_MAX_MS: 10000, // 最大重试延迟
  TIMEOUT_CONNECT_MS: 15000, // 连接超时
  TIMEOUT_READ_MS: 60000, // 读取超时 (60s，流式由 Provider 侧空闲超时兜底)
  CIRCUIT_BREAKER_THRESHOLD: 3, // 熔断阈值
  CIRCUIT_BREAKER_RESET_MS: 30000, // 熔断恢复时间 (30秒后重试)
};

// === 错误分类 ===
export type LLMErrorType =
  | "no_key"
  | "auth"
  | "billing"
  | "rate_limit"
  | "capacity"
  | "server"
  | "timeout"
  | "network"
  | "refusal"
  | "unsupported"
  | "cancelled"
  | "unknown";
export interface LLMError {
  type: LLMErrorType;
  message: string;
  retryable: boolean;
  statusCode?: number;
}

/** 供应商和客户端用 Error.name 标记的特殊错误 */
export const LLM_ERROR_NAMES = {
  refusal: "RefusalError",
  unsupported: "UnsupportedError",
  noKey: "NoKeyError",
} as const;

export function namedError(name: string, message: string): Error {
  return Object.assign(new Error(message), { name });
}

/** 连接类故障的常见原文：Node 的错误码、socket hang up、证书错误、OpenAI SDK 的 Connection error. */
const NETWORK_ERROR =
  /econnrefused|enotfound|econnreset|epipe|ehostunreach|enetunreach|eai_again|socket hang up|connection error|fetch failed|network|certificate/;

/** 状态码：SDK 错误对象上的 status，或 claude.ts 的 "API Error 401: ..." 文本 */
function statusOf(err: Record<string, unknown> | undefined, msg: string): number | undefined {
  const direct = err?.status ?? err?.statusCode;
  if (typeof direct === "number") return direct;
  const m = msg.match(/api error (\d{3})/);
  return m ? Number(m[1]) : undefined;
}

/**
 * @param opts.aborted 调用方是否知道用户取消了这次请求。Node 在连接中途断开时也会报
 *   "aborted"，只有确知用户没有取消（false）时才能断定是网络问题；不传则按取消处理。
 */
export function classifyError(error: unknown, opts?: { aborted?: boolean }): LLMError {
  const err = error as Record<string, unknown> | undefined;
  const name = String(err?.name || "");
  const raw = String(err?.message || error || "");
  const msg = raw.toLowerCase();
  const code = statusOf(err, msg);
  const make = (type: LLMErrorType, retryable: boolean): LLMError => ({
    type,
    message: raw || "未知错误",
    retryable,
    ...(code !== undefined ? { statusCode: code } : {}),
  });

  if (
    name === "AbortError" ||
    msg.includes("aborted") ||
    msg.includes("aborterror") ||
    err?.code === "ABORT_ERR"
  ) {
    if (opts?.aborted === false) return make("network", true);
    return { type: "cancelled", message: "请求已取消", retryable: false };
  }
  if (name === LLM_ERROR_NAMES.refusal) return make("refusal", false);
  if (name === LLM_ERROR_NAMES.unsupported) return make("unsupported", false);
  if (name === LLM_ERROR_NAMES.noKey) return make("no_key", false);
  // 余额不足要先于 429 判断：OpenAI 的 insufficient_quota 也是 429，重试没有意义
  if (code === 402 || /insufficient_quota|credit balance|billing/.test(msg))
    return make("billing", false);
  if (code === 401 || code === 403) return make("auth", false);
  if (code === 429 || /rate.?limit|too many requests/.test(msg)) return make("rate_limit", true);
  if (code === 503 || code === 529 || msg.includes("overloaded")) return make("capacity", true);
  if (code !== undefined && code >= 500) return make("server", true);
  if (/timeout|timed out|etimedout/.test(msg)) return make("timeout", true);
  if (NETWORK_ERROR.test(msg)) return make("network", true);
  return make("unknown", false);
}

// === 熔断器 ===
class CircuitBreaker {
  private failures = new Map<string, { count: number; openUntil: number }>();
  isOpen(model: string): boolean {
    const state = this.failures.get(model);
    if (!state) return false;
    if (Date.now() > state.openUntil) {
      this.failures.delete(model);
      return false;
    } // 熔断恢复
    return state.count >= LLM_CONFIG.CIRCUIT_BREAKER_THRESHOLD;
  }
  recordFailure(model: string): void {
    const state = this.failures.get(model) || { count: 0, openUntil: 0 };
    state.count++;
    if (state.count >= LLM_CONFIG.CIRCUIT_BREAKER_THRESHOLD)
      state.openUntil = Date.now() + LLM_CONFIG.CIRCUIT_BREAKER_RESET_MS;
    this.failures.set(model, state);
  }
  recordSuccess(model: string): void {
    this.failures.delete(model);
  }
  keys(): string[] {
    return [...this.failures.keys()];
  }
  getState(model: string): { open: boolean; failCount: number } {
    const state = this.failures.get(model);
    return { open: this.isOpen(model), failCount: state?.count || 0 };
  }
}

// === 请求队列 ===
interface QueuedRequest<T> {
  execute: () => Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
  model: string;
}
class RequestQueue {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 异构队列需要类型擦除
  private queues = new Map<string, QueuedRequest<any>[]>();
  private running = new Map<string, number>();
  async enqueue<T>(model: string, execute: () => Promise<T>): Promise<T> {
    const currentRunning = this.running.get(model) || 0;
    if (currentRunning < LLM_CONFIG.MAX_CONCURRENCY_PER_MODEL) return this.run(model, execute);
    const queue = this.queues.get(model) || [];
    if (queue.length >= LLM_CONFIG.MAX_QUEUE_LENGTH) throw new Error("请求队列已满，请稍后重试");
    return new Promise((resolve, reject) => {
      queue.push({ execute, resolve, reject, model });
      this.queues.set(model, queue);
    });
  }
  private async run<T>(model: string, execute: () => Promise<T>): Promise<T> {
    this.running.set(model, (this.running.get(model) || 0) + 1);
    try {
      return await execute();
    } finally {
      this.running.set(model, (this.running.get(model) || 1) - 1);
      this.processQueue(model);
    }
  }
  private processQueue(model: string): void {
    const queue = this.queues.get(model);
    if (!queue || queue.length === 0) return;
    const currentRunning = this.running.get(model) || 0;
    if (currentRunning >= LLM_CONFIG.MAX_CONCURRENCY_PER_MODEL) return;
    const next = queue.shift()!;
    this.run(model, next.execute).then(next.resolve).catch(next.reject);
  }
  getStats(): Record<string, { running: number; queued: number }> {
    const stats: Record<string, { running: number; queued: number }> = {};
    for (const [model, count] of this.running)
      stats[model] = { running: count, queued: this.queues.get(model)?.length || 0 };
    return stats;
  }
}

// === 重试逻辑 ===
async function withRetry<T>(
  fn: () => Promise<T>,
  model: string,
  breaker: CircuitBreaker,
  signal?: AbortSignal,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= LLM_CONFIG.RETRY_MAX; attempt++) {
    try {
      const result = await fn();
      breaker.recordSuccess(model);
      return result;
    } catch (error) {
      lastError = error;
      const classified = classifyError(error, { aborted: signal?.aborted === true });
      if (!classified.retryable || attempt === LLM_CONFIG.RETRY_MAX) {
        // Key 无效、余额不足、拒答等不是服务故障，不计入熔断，否则真实原因会被“已暂停”盖住
        if (classified.retryable) breaker.recordFailure(model);
        throw error;
      }
      const delay = Math.min(
        LLM_CONFIG.RETRY_BASE_MS * Math.pow(2, attempt) + Math.random() * 500,
        LLM_CONFIG.RETRY_MAX_MS,
      ); // 指数退避 + jitter
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastError;
}

// === LLM 客户端 ===
export interface LLMRequest {
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  tools?: ToolSchema[];
  userId?: string;
  requestId?: string;
  signal?: AbortSignal;
}
export interface LLMResponse {
  success: boolean;
  data?: string;
  model: string;
  error?: LLMError;
  retryCount?: number;
}
export interface LLMStreamCallbacks {
  onToken: (token: string) => void;
  onToolCall?: (calls: ToolCallInfo[]) => void;
  onComplete: (text: string, meta: { model: string }) => void;
  onError: (error: LLMError) => void;
}

/**
 * 出错不换模型：用户选了哪个模型就只请求哪个模型，失败就把分类后的错误交给调用方。
 * 非流式请求对同一个模型做有限次重试（withRetry），流式不重试。
 */
export interface ClientRoute {
  create(ref: string): AIProvider;
  tools(ref: string): boolean;
  configured(): Record<ModelFamily, boolean>;
}
export class LLMClient extends EventEmitter {
  private breaker = new CircuitBreaker();
  private queue = new RequestQueue();
  private providers: Map<string, AIProvider>;
  constructor(
    providers: Map<string, AIProvider>,
    private route?: ClientRoute,
  ) {
    super();
    this.providers = providers;
  }

  /** 按模型目录的系列找供应商；目录里没有的模型返回 undefined */
  private getProviderForModel(model: string): AIProvider | undefined {
    const family = familyOf(model);
    return family ? this.providers.get(PROVIDER_NAMES[family]) : undefined;
  }

  /** 发请求前的检查，返回可用的供应商，或要直接报告的错误（此时不发任何请求） */
  private check(model: string): LLMError | undefined {
    if (this.breaker.isOpen(model))
      return {
        type: "unknown",
        message: "这个模型连续出错，已暂停 30 秒，请稍后再试",
        retryable: false,
      };
    if (this.route) return;
    const provider = this.getProviderForModel(model);
    if (!provider) return { type: "unknown", message: "未知模型: " + model, retryable: false };
    if (provider.isConfigured?.() === false)
      return classifyError(namedError(LLM_ERROR_NAMES.noKey, "未配置 API Key"));
  }

  // 在出队和每次重试时重新核对版本，禁止复用已经停用的目标。
  private create(model: string): AIProvider {
    return this.route ? this.route.create(model) : this.getProviderForModel(model)!.setModel(model);
  }

  async chat(request: LLMRequest): Promise<LLMResponse> {
    const model = request.model;
    const problem = this.check(model);
    if (problem) return { success: false, model, error: problem };
    try {
      const data = await this.queue.enqueue<string>(model, () =>
        withRetry(
          () => this.create(model).chat(request.messages),
          model,
          this.breaker,
          request.signal,
        ),
      );
      return { success: true, data, model };
    } catch (error) {
      return {
        success: false,
        model,
        error: classifyError(error, { aborted: request.signal?.aborted === true }),
      };
    }
  }

  async chatStream(request: LLMRequest, callbacks: LLMStreamCallbacks): Promise<void> {
    const model = request.model;
    if (request.signal?.aborted) {
      callbacks.onError({ type: "cancelled", message: "请求已取消", retryable: false });
      return;
    }
    const problem = this.check(model);
    if (problem) {
      callbacks.onError(problem);
      return;
    }
    // 空数组按不带工具处理；带工具时模型必须在目录里标明支持工具
    const tools = request.tools?.length ? request.tools : undefined;
    if (tools && !(this.route ? this.route.tools(model) : getModel(model)?.capabilities.tools)) {
      callbacks.onError(
        classifyError(namedError(LLM_ERROR_NAMES.unsupported, "该模型暂不支持工具调用")),
      );
      return;
    }
    return this.queue.enqueue(
      model,
      () =>
        new Promise<void>((resolve) => {
          let ended = false;
          const wrappedCallbacks = {
            onToken: callbacks.onToken,
            onToolCall: callbacks.onToolCall || ((): void => {}),
            signal: request.signal,
            onComplete: (text: string): void => {
              if (ended) return;
              ended = true;
              this.breaker.recordSuccess(model);
              callbacks.onComplete(text, { model });
              resolve();
            },
            onError: (error: Error): void => {
              if (ended) return;
              ended = true;
              const classified = classifyError(error, {
                aborted: request.signal?.aborted === true,
              });
              if (classified.type === "cancelled") {
                callbacks.onError(classified);
                resolve();
                return;
              }
              if (classified.retryable) this.breaker.recordFailure(model);
              callbacks.onError(classified);
              resolve();
            },
          };
          const provider = this.create(model);
          if (tools && !provider.chatWithTools) {
            wrappedCallbacks.onError(
              namedError(LLM_ERROR_NAMES.unsupported, "该接口未接入工具调用"),
            );
            return;
          }
          const p = tools
            ? provider.chatWithTools!(request.messages, tools, wrappedCallbacks)
            : provider.chatStream(request.messages, wrappedCallbacks);
          p.catch((e: Error) => wrappedCallbacks.onError(e));
        }),
    );
  }

  getStats(): {
    queue: Record<string, { running: number; queued: number }>;
    breakers: Record<string, { open: boolean; failCount: number }>;
    configured: Record<ModelFamily, boolean>;
  } {
    const breakers: Record<string, { open: boolean; failCount: number }> = {};
    const ids = this.route ? this.breaker.keys() : MODEL_CATALOG.map((m) => m.id);
    for (const id of ids) breakers[id] = this.breaker.getState(id);
    // 只给“配没配 Key”的布尔值，界面据此选默认模型；Key 本身不出主进程
    const isConfigured = (family: ModelFamily): boolean => {
      const provider = this.providers.get(PROVIDER_NAMES[family]);
      return provider !== undefined && provider.isConfigured?.() !== false;
    };
    return {
      queue: this.queue.getStats(),
      breakers,
      configured: this.route?.configured() ?? {
        claude: isConfigured("claude"),
        gpt: isConfigured("gpt"),
        deepseek: isConfigured("deepseek"),
        gemini: isConfigured("gemini"),
      },
    };
  }
}

// === 给用户看的报错 ===
const ERROR_REASONS: Record<Exclude<LLMErrorType, "cancelled" | "unknown" | "no_key">, string> = {
  auth: "API Key 无效或没有权限",
  billing: "余额或额度不足",
  rate_limit: "请求太频繁，被限流了，请稍后再试",
  capacity: "服务繁忙，请稍后再试",
  server: "供应商服务出错，请稍后再试",
  timeout: "请求超时",
  network: "网络连接失败或中途断开，请检查网络、代理和接口地址",
  refusal: "模型拒绝回答这个请求",
  unsupported: "这个模型暂不支持 Agent 工具调用，请重新选择模型",
};

/** 把已知的 Key 和形如 sk-... 的片段打码，供应商的报错原文里可能带着它们 */
export function redactSecrets(text: string, secrets: string[] = []): string {
  let out = text;
  for (const secret of secrets) if (secret) out = out.split(secret).join("***");
  return out.replace(/sk-[A-Za-z0-9_\-*.]{6,}/g, "sk-***");
}

/** 报错格式：【供应商 · 模型】原因。不换模型，所以这里的模型就是用户选的那个 */
export function getUserFriendlyError(
  error: LLMError,
  ctx: { model: string; secrets?: string[]; provider?: string },
): string {
  if (error.type === "cancelled") return "已停止";
  const family = familyOf(ctx.model);
  const provider = ctx.provider ?? (family ? PROVIDER_LABELS[family] : "未知供应商");
  let reason: string;
  if (error.type === "unknown") reason = redactSecrets(error.message, ctx.secrets) || "请求失败";
  else if (error.type === "no_key")
    reason = "还没有配置 API Key，请前往「设置 → 供应商」添加或编辑供应商";
  // 拒答的原文由供应商适配层用中文写好，可能带类别
  else if (error.type === "refusal") reason = error.message || ERROR_REASONS.refusal;
  else reason = ERROR_REASONS[error.type];
  return `【${provider} · ${ctx.model}】${reason}`;
}
