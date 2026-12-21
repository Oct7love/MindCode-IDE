# 第一期：模型精简 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 应用里只剩 Claude 和 GPT 的当前型号，模型清单只有一份；出错不换模型、给出可读的报错；行内补全关闭。

**Architecture:** 新建一份主进程和渲染进程共用的模型目录 `src/shared/models/catalog.ts`，所有模型名、能力、默认值都从这里读。主进程只保留 Claude、OpenAI 两个供应商（仍从环境变量读 Key），按目录里的“系列”路由。`llm-client.ts` 去掉所有换模型的逻辑，错误统一分类并带上供应商和模型名。

**Tech Stack:** Electron 30.5.1、TypeScript、React 18、Zustand、Vitest（jsdom）。`claude.ts` 用 Node `https` 直连 `/v1/messages`；`openai.ts` 用 `openai` SDK 4.104 的 Chat Completions。

**Spec:** `docs/superpowers/specs/2026-12-21-model-providers-design.md`（第 8 节“计划阶段的核实结果”优先于前文）

## Global Constraints

- 分支 `feat/model-providers`，只在本机提交，**不推送**。提交时只 `git add` 本任务列出的文件；**不得暂存** `package.json`、`docs/audits/`、`scripts/`（都是用户自己的未提交内容）。
- 不新增、不删除依赖，不改 `package.json` / `package-lock.json`。
- 每条命令前加 `export PATH=/opt/homebrew/opt/node@20/bin:$PATH`。
- 每个任务结束时 `npm run lint` 退出码 0（警告上限卡死在 555，现在正好 555：新代码不得带来任何新警告，每个函数都要写返回类型；删文件后警告数下降是正常的，**不要**改 `--max-warnings`），`npm test` 全绿。
- 测试不得发真实请求，也不得监听本机端口（沙盒禁止连 127.0.0.1）：Claude 用 `vi.mock("https")`，OpenAI 用 `vi.mock("openai")`。
- Claude 请求体只允许这些顶层字段：`model`、`max_tokens`、`stream`、`system`、`messages`、`tools`。不得出现 `temperature`、`top_p`、`top_k`、`thinking`、`tool_choice`。
- OpenAI 请求不得出现 `max_tokens`、`temperature`、`top_p`；输出上限用 `max_completion_tokens`。
- API Key 不得出现在日志、错误文本或任何发给渲染进程的内容里。
- 主进程向渲染进程推送只用 `sendToRenderer`；新增或保留的 `typedOn` 处理函数要有 `validateSender`。
- 界面文案用中文。
- 模型 ID 的字面量只允许出现在 `src/shared/models/catalog.ts`（Task 7 的守卫测试强制）。

## Review Focus

1. **打开一条旧对话，它保存的模型是已删除的 ID**（如 `deepseek-chat`、`claude-opus-4-6`）：应改用默认模型，不崩溃，也不拿旧 ID 去请求。→ Task 6 的 `useAIStore` 测试。
2. **只配了 OpenAI 的 Key，默认模型却是 Claude**：第一条消息应得到“【Anthropic 官方 · claude-sonnet-5-5】还没有配置 API Key…”，且不发任何请求。→ Task 3。
3. **Claude 只思考、没出正文就到了长度上限**（`stop_reason: "max_tokens"` 且正文为空）：应提示原因，不能显示成空回复。→ Task 4。
4. **OpenAI 的 401 报错里带着半遮挡的 Key**（`Incorrect API key provided: sk-proj-…abcd`）：显示给用户前要打码。→ Task 3。
5. **带工具的请求落到不支持工具的模型上**（Agent 模式 + GPT）：主进程直接返回“暂不支持 Agent 工具调用”，不调用供应商。→ Task 4。

---

## 文件结构

**新建**
- `src/shared/models/catalog.ts`：模型目录（唯一来源）
- `src/test/unit/shared/model-catalog.test.ts`
- `src/test/unit/shared/no-stray-model-ids.test.ts`：守卫测试
- `src/test/unit/core/llm-client-errors.test.ts`
- `src/test/unit/core/claude-provider.test.ts`
- `src/test/unit/core/openai-provider.test.ts`

**删除**
- `src/core/ai/providers/{gemini,deepseek,glm,codesuc}.ts`
- `src/core/ai/router.ts`、`src/core/ai/model-router.ts`、`src/core/ai/completion-enhancer.ts`
- `src/renderer/components/AIPanel/AISettings.tsx`
- `src/renderer/components/ChatPanel.tsx`、`ChatPanel.css`
- `src/renderer/components/SettingsPanel.tsx`
- `src/renderer/components/Settings/SettingsPanel.tsx`、`SettingsPanel.css`（同目录的 `KeybindingsPanel.*` 保留）
- `src/renderer/components/Editor.tsx`、`Editor.css`
- `src/renderer/hooks/useCompletion.ts`

删除前每个文件都要再 grep 一次确认没有导入者；删除 CSS 前确认没有别的文件 `import` 它。如果发现有活的导入者，**不要删**，改为把里面的模型名换成目录引用，并在台账里记一条 Ruling。

---

### Task 1: 模型目录

**Files:**
- Create: `src/shared/models/catalog.ts`
- Test: `src/test/unit/shared/model-catalog.test.ts`

**Interfaces:**
- Produces:

```ts
export type ModelFamily = "claude" | "gpt";
export interface CatalogModel {
  id: string; // 发给接口的模型名
  family: ModelFamily;
  label: string;
  desc: string;
  contextWindow: number;
  maxOutput: number;
  capabilities: { tools: boolean; vision: boolean }; // 应用当前能否这样用，不是模型本身的能力
}
export const MODEL_CATALOG: readonly CatalogModel[];
export const DEFAULT_CHAT_MODEL = "claude-sonnet-5-5";
export const DEFAULT_FAST_MODEL = "claude-haiku-5-5";
export const DEFAULT_GPT_MODEL = "gpt-6.2-sol";
export const DEFAULT_MAX_OUTPUT_TOKENS = 32000;
export const PROVIDER_LABELS: Record<ModelFamily, string>; // { claude: "Anthropic 官方", gpt: "OpenAI 官方" }
export const PROVIDER_NAMES: Record<ModelFamily, "claude" | "openai">;
export function getModel(id: string): CatalogModel | undefined;
export function familyOf(id: string): ModelFamily | undefined; // 只查目录，查不到返回 undefined
export function resolveModelId(id: string | null | undefined): string; // 不在目录里 → DEFAULT_CHAT_MODEL
export function modelsWith(cap: "tools" | "vision"): string[];
export function isInlineCompletionAvailable(): boolean; // 第一期恒为 false
```

目录内容（顺序即界面顺序）：

| id | label | desc | contextWindow | maxOutput | tools | vision |
|---|---|---|---|---|---|---|
| `claude-fable-5-2` | Claude Fable 5.2 | 最强，适合最难的任务 | 1000000 | 128000 | true | true |
| `claude-opus-5-5` | Claude Opus 5.5 | 复杂编码与长任务 | 1000000 | 128000 | true | true |
| `claude-sonnet-5-5` | Claude Sonnet 5.5 | 日常编码，速度与能力均衡 | 1000000 | 128000 | true | true |
| `claude-haiku-5-5` | Claude Haiku 5.5 | 最快、最省 | 1000000 | 128000 | true | true |
| `gpt-6.3-astra` | GPT-6.3 Astra | OpenAI 旗舰，复杂推理与编码 | 1050000 | 128000 | false | false |
| `gpt-6.2-sol` | GPT-6.2 Sol | 智能与成本均衡 | 1050000 | 128000 | false | false |
| `gpt-6-luna` | GPT-6 Luna | 低价、大批量 | 1050000 | 128000 | false | false |

文件头注释写明：核对日期 2026-12-21、来源链接（spec 第 9 节）、GPT 的 `tools` / `vision` 为 false 的原因（spec 8.2）。

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, expect, it } from "vitest";
import {
  MODEL_CATALOG, DEFAULT_CHAT_MODEL, DEFAULT_FAST_MODEL, DEFAULT_GPT_MODEL, familyOf, getModel,
  isInlineCompletionAvailable, modelsWith, resolveModelId,
} from "../../../shared/models/catalog";

describe("模型目录", () => {
  it("只有 Claude 和 GPT 两个系列，ID 与官网一致", () => {
    expect(MODEL_CATALOG.map((m) => m.id)).toEqual([
      "claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5",
      "gpt-6.3-astra", "gpt-6.2-sol", "gpt-6-luna",
    ]);
    expect(new Set(MODEL_CATALOG.map((m) => m.family))).toEqual(new Set(["claude", "gpt"]));
  });
  it("默认模型都在目录里", () => {
    expect(getModel(DEFAULT_CHAT_MODEL)?.family).toBe("claude");
    expect(getModel(DEFAULT_FAST_MODEL)?.family).toBe("claude");
    expect(getModel(DEFAULT_GPT_MODEL)?.family).toBe("gpt");
  });
  it("旧的或未知的 ID 换成默认模型，目录里的 ID 原样返回", () => {
    for (const old of ["claude-opus-4-6", "claude-sonnet-4-5-20250929", "gpt-4o", "deepseek-chat", "[次]gemini-3-pro-preview", "", null, undefined])
      expect(resolveModelId(old)).toBe(DEFAULT_CHAT_MODEL);
    expect(resolveModelId("gpt-6.2-sol")).toBe("gpt-6.2-sol");
  });
  it("familyOf 只认目录里的模型", () => {
    expect(familyOf("claude-opus-5-5")).toBe("claude");
    expect(familyOf("gpt-6-luna")).toBe("gpt");
    expect(familyOf("claude-opus-4-6")).toBeUndefined();
  });
  it("第一期只有 Claude 能用工具和图片", () => {
    expect(modelsWith("tools").every((id) => familyOf(id) === "claude")).toBe(true);
    expect(modelsWith("tools")).toHaveLength(4);
    expect(modelsWith("vision")).toEqual(modelsWith("tools"));
  });
  it("行内补全在第一期关闭", () => {
    expect(isInlineCompletionAvailable()).toBe(false);
  });
});
```

- [ ] **Step 2: 运行，确认失败** — `npx vitest run src/test/unit/shared/model-catalog.test.ts`，Expected: FAIL（找不到模块）。
- [ ] **Step 3: 实现 `src/shared/models/catalog.ts`**，内容按上表和 Interfaces。
- [ ] **Step 4: 运行，确认通过**，再跑 `npm run lint`（555 警告）。
- [ ] **Step 5: 提交** — `git add src/shared/models/catalog.ts src/test/unit/shared/model-catalog.test.ts && git commit -m "feat(ai): 新增统一的模型目录（只含 Claude 与 GPT 当前型号）"`

---

### Task 2: 主进程只保留 Claude / OpenAI，按目录路由

**Files:**
- Delete: `src/core/ai/providers/{gemini,deepseek,glm,codesuc}.ts`、`src/core/ai/router.ts`
- Modify: `src/shared/types/ai.ts`（`AIProviderType = "claude" | "openai"`；`AIProvider` 增加可选 `isConfigured?(): boolean`）
- Modify: `src/core/ai/config.ts`（`AIConfig`、`DEFAULT_BASE_URLS`、`DEFAULT_MODELS`、`defaultAIConfig` 只留 `claude`、`openai`；默认模型分别引用 `DEFAULT_CHAT_MODEL` 和 `DEFAULT_GPT_MODEL`）
- Modify: `src/core/ai/providers/base.ts`（`name` 联合类型；删除 `modelMapping`，`getModel()` 直接返回 `runtimeModel || config.model`；新增 `isConfigured(): boolean { return !!this.config.apiKey; }`）
- Modify: `src/core/ai/providers/claude.ts`、`openai.ts`（`models` 列表改为从目录按系列生成，价格字段填 0）
- Modify: `src/core/ai/providers/index.ts`、`src/core/ai/index.ts`（去掉已删模块的导出）
- Modify: `src/core/ai/llm-client.ts`（`getProviderForModel` 改为按 `familyOf` + `PROVIDER_NAMES` 查；查不到返回 `undefined`）
- Modify: `src/main/ipc/ai-handlers.ts`（`getProviders()` 只建 `claude`、`openai`；删除 Codesuc 的启动探测；`getProviderForModel` 改为按目录查，查不到 `throw new Error("未知模型: " + model)`）
- Modify: `src/core/ai/request-optimizer.ts`（`warmupEndpoints` 只留 `claude`、`openai`）
- Modify: `src/test/unit/ipc/ai-completion-stream.test.ts`（去掉对四个已删模块的 `vi.mock`）
- Test: `src/test/unit/core/llm-client-errors.test.ts`（本任务先建文件，只写路由部分）

**Interfaces:**
- Consumes: Task 1 的 `familyOf`、`PROVIDER_NAMES`、`DEFAULT_CHAT_MODEL`、`DEFAULT_GPT_MODEL`、`MODEL_CATALOG`。
- Produces: `LLMClient` 的构造参数仍是 `Map<string, AIProvider>`，键只有 `"claude"`、`"openai"`；未知模型在流式路径上得到 `onError({ type: "unknown", message: "未知模型: <id>", retryable: false })`，非流式路径返回 `{ success: false, error: 同上 }`，两种情况都不调用任何供应商。

- [ ] **Step 1: 写失败的测试**（`llm-client-errors.test.ts`，沿用 `llm-client-abort.test.ts` 里 `mockProvider` 的写法，给两个假供应商各配一个 `vi.fn()` 的 `chatStream`）

```ts
it("Claude 型号发给 claude 供应商，GPT 型号发给 openai 供应商", async () => {
  await client.chatStream({ model: "claude-sonnet-5-5", messages }, callbacks);
  expect(claudeStream).toHaveBeenCalledTimes(1);
  expect(openaiStream).not.toHaveBeenCalled();
  await client.chatStream({ model: "gpt-6.2-sol", messages }, callbacks);
  expect(openaiStream).toHaveBeenCalledTimes(1);
});
it("已删除的旧型号不会落到任何供应商，直接报未知模型", async () => {
  for (const old of ["deepseek-chat", "glm-4.7", "codesuc-opus", "claude-opus-4-6", "[次]gemini-3-pro-preview"]) {
    const onError = vi.fn();
    await client.chatStream({ model: old, messages }, { ...callbacks, onError });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: `未知模型: ${old}` }));
  }
  expect(claudeStream).not.toHaveBeenCalled();
  expect(openaiStream).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: 运行，确认失败** — Expected: 第二条 FAIL（旧代码把未知前缀默认发给 claude）。
- [ ] **Step 3: 按 Files 清单修改和删除。** 删除前先 `grep -rn "providers/\(gemini\|deepseek\|glm\|codesuc\)\|ai/router" src` 确认只剩本任务要改的引用。
- [ ] **Step 4: 运行** — `npx vitest run src/test/unit/core src/test/unit/ipc src/test/unit/shared` 全绿；`npm run lint` 通过（类型检查会指出遗漏的引用，逐个按上面的规则改掉）。
- [ ] **Step 5: 提交** — `git commit -m "refactor(ai): 主进程只保留 Claude 与 OpenAI 两个供应商，按模型目录路由"`

---

### Task 3: 出错不换模型，报错说清供应商、模型和原因

**Files:**
- Modify: `src/core/ai/llm-client.ts`
- Modify: `src/main/ipc/ai-handlers.ts`
- Modify: `src/shared/types/ipc.ts`、`src/main/preload.ts`
- Modify: `src/renderer/components/AIPanel/hooks/useChatEngine.ts`（以及类型检查指出的其他调用处）
- Modify: `src/test/unit/core/llm-client-abort.test.ts`（去掉 `onFallback`）
- Test: `src/test/unit/core/llm-client-errors.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `familyOf`、`PROVIDER_LABELS`；Task 2 的 `isConfigured`。
- Produces（`llm-client.ts`）：

```ts
export type LLMErrorType =
  | "no_key" | "auth" | "billing" | "rate_limit" | "capacity" | "server"
  | "timeout" | "network" | "refusal" | "unsupported" | "cancelled" | "unknown";
export interface LLMError { type: LLMErrorType; message: string; retryable: boolean; statusCode?: number }
export function classifyError(error: unknown): LLMError;
export function redactSecrets(text: string, secrets?: string[]): string;
export function getUserFriendlyError(error: LLMError, ctx: { model: string; secrets?: string[] }): string;
// LLMResponse 去掉 usedFallback；LLMStreamCallbacks.onComplete 变为 (text: string, meta: { model: string }) => void；删除 onFallback
```

删除：`LLM_CONFIG.FALLBACK_MODELS`、`getFallbackModel`、`suggestFallback`、`"fallback"` 事件、`usedFallback`、IPC 通道 `ai-stream-fallback`、`StreamFallbackData`、preload 里的 `onFallback`。渲染进程里 `usedFallbackModel`、“已自动切换到 …” 的文案一并删除。

保留：非流式 `chat()` 对**同一个模型**的自动重试（`withRetry`，最多 2 次），流式不重试；熔断器保留，熔断期间返回 `{ type: "unknown", message: "这个模型连续出错，已暂停 30 秒，请稍后再试", retryable: false }`。`getStats()` 里硬编码的模型列表改为 `MODEL_CATALOG.map((m) => m.id)`。

`classifyError` 的规则（按顺序，先中先得；状态码取 `err.status`、`err.statusCode`，或从 `API Error (\d{3})` 里取）：

| 条件 | type | retryable |
|---|---|---|
| `name === "AbortError"` 或消息含 `aborted` / `code === "ABORT_ERR"` | cancelled | false |
| `name === "RefusalError"` | refusal | false |
| `name === "UnsupportedError"` | unsupported | false |
| `name === "NoKeyError"` | no_key | false |
| 状态码 402，或消息匹配 `/insufficient_quota\|credit balance\|billing/i` | billing | false |
| 状态码 401 / 403 | auth | false |
| 状态码 429，或消息匹配 `/rate.?limit\|too many requests/i` | rate_limit | true |
| 状态码 503 / 529，或消息匹配 `/overloaded/i` | capacity | true |
| 其余 5xx | server | true |
| 消息匹配 `/timeout\|timed out\|etimedout/i` | timeout | true |
| 消息匹配 `/econnrefused\|enotfound\|econnreset\|fetch failed\|network/i` | network | true |
| 其他 | unknown（`message` 取原始消息） | false |

`getUserFriendlyError` 的输出：`cancelled` 返回 `"已停止"`；其余为 `【<供应商> · <模型>】<原因>`，供应商取 `PROVIDER_LABELS[familyOf(model)]`，查不到写 `未知供应商`。原因文案：

| type | 原因 |
|---|---|
| no_key | 还没有配置 API Key。请在项目根目录的 .env 里设置 MINDCODE_CLAUDE_API_KEY 或 MINDCODE_OPENAI_API_KEY，然后重启应用 |
| auth | API Key 无效或没有权限 |
| billing | 余额或额度不足 |
| rate_limit | 请求太频繁，被限流了，请稍后再试 |
| capacity | 服务繁忙，请稍后再试 |
| server | 供应商服务出错，请稍后再试 |
| timeout | 请求超时 |
| network | 网络连接失败，请检查网络、代理和接口地址 |
| refusal | 模型拒绝回答这个请求 |
| unsupported | 这个模型暂不支持 Agent 工具调用，请换用 Claude 型号 |
| unknown | `redactSecrets(error.message)`，为空则“请求失败” |

`redactSecrets(text, secrets)`：把 `secrets` 里每个非空字符串替换成 `***`，再把匹配 `/sk-[A-Za-z0-9_\-*.]{6,}/g` 的片段替换成 `sk-***`。

`LLMClient` 在调用供应商前：`provider.isConfigured?.() === false` → 以 `NoKeyError` 结束，不发请求。

`ai-handlers.ts`：所有发给渲染进程的 AI 错误文本（`ai-chat`、`ai-chat-stream`、`ai-chat-stream-with-tools` 的 `onError` 和 `catch`）都走 `getUserFriendlyError(classifyError(e), { model, secrets: [defaultAIConfig.claude.apiKey, defaultAIConfig.openai.apiKey] })`；删除 `onFallback` 推送。

- [ ] **Step 1: 写失败的测试**（追加到 `llm-client-errors.test.ts`）

```ts
it("流式请求出错：只调用一次供应商，不换模型，错误原样交给调用方", async () => {
  claudeStream.mockImplementation(async (_m, cb) => cb.onError(new Error("API Error 529: overloaded")));
  const onError = vi.fn();
  await client.chatStream({ model: "claude-opus-5-5", messages }, { ...callbacks, onError }).catch(() => {});
  expect(claudeStream).toHaveBeenCalledTimes(1);
  expect(openaiStream).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: "capacity" }));
});
it("非流式请求重试时始终是同一个模型", async () => {
  const models: string[] = [];
  // 假供应商的 setModel 记录收到的模型名，chat 前两次抛 429、第三次成功；用 vi.useFakeTimers() 推进退避等待
  const res = await client.chat({ model: "claude-sonnet-5-5", messages });
  expect(res.success).toBe(true);
  expect(new Set(models)).toEqual(new Set(["claude-sonnet-5-5"]));
});
it("没配 Key：不发请求，报 no_key", async () => {
  // claude 假供应商 isConfigured 返回 false
  const onError = vi.fn();
  await client.chatStream({ model: "claude-sonnet-5-5", messages }, { ...callbacks, onError }).catch(() => {});
  expect(claudeStream).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: "no_key" }));
});
it.each([
  ["API Error 401: invalid x-api-key", "auth", false],
  ["API Error 400: Your credit balance is too low", "billing", false],
  [Object.assign(new Error("You exceeded your current quota (insufficient_quota)"), { status: 429 }), "billing", false],
  [Object.assign(new Error("Rate limit reached"), { status: 429 }), "rate_limit", true],
  ["API Error 529: Overloaded", "capacity", true],
  ["API Error 500: internal", "server", true],
  ["Failed to generate a moderate response", "unknown", false], // 旧代码会因为含 "rate" 误判成限流
  ["connect ECONNREFUSED 1.2.3.4:443", "network", true],
])("classifyError(%s) → %s", (input, type, retryable) => {
  const c = classifyError(typeof input === "string" ? new Error(input) : input);
  expect([c.type, c.retryable]).toEqual([type, retryable]);
});
it("给用户的报错带供应商和模型名，不带 Key", () => {
  const text = getUserFriendlyError(
    { type: "unknown", message: "Incorrect API key provided: sk-proj-abcd1234****wxyz, token=SECRET-123", retryable: false },
    { model: "gpt-6.2-sol", secrets: ["SECRET-123", ""] },
  );
  expect(text.startsWith("【OpenAI 官方 · gpt-6.2-sol】")).toBe(true);
  expect(text).not.toContain("sk-proj-abcd1234");
  expect(text).not.toContain("SECRET-123");
  expect(getUserFriendlyError({ type: "no_key", message: "", retryable: false }, { model: "claude-sonnet-5-5" }))
    .toContain("【Anthropic 官方 · claude-sonnet-5-5】还没有配置 API Key");
  expect(getUserFriendlyError({ type: "cancelled", message: "", retryable: false }, { model: "x" })).toBe("已停止");
});
```

- [ ] **Step 2: 运行，确认失败**（新类型、新签名都还不存在）。
- [ ] **Step 3: 实现** `llm-client.ts` 的改动，再改 `ai-handlers.ts`、`ipc.ts`、`preload.ts`、`useChatEngine.ts`；类型检查指出的其余 `usedFallback` / `onFallback` 使用处一并删除。
- [ ] **Step 4: 运行** — `npx vitest run src/test/unit/core src/test/unit/ipc` 全绿（含契约测试 `contract-registry.test.ts`：通道从契约和注册处同时删掉）；`npm run lint`。
- [ ] **Step 5: 提交** — `git commit -m "feat(ai): 出错不再自动换模型，报错写明供应商、模型和原因"`

---

### Task 4: Claude / GPT 请求适配当前型号

**Files:**
- Modify: `src/core/ai/providers/base.ts`（`getMaxTokens()` 默认值改为 `DEFAULT_MAX_OUTPUT_TOKENS`；删除 `getTemperature()`）
- Modify: `src/core/ai/providers/claude.ts`
- Modify: `src/core/ai/providers/openai.ts`
- Modify: `src/core/ai/llm-client.ts`（`tools` 为非空数组才算带工具，空数组按不带工具走 `chatStream`；带工具时若 `getModel(model)?.capabilities.tools !== true` → 以 `UnsupportedError` 结束，不调用供应商）
- Test: `src/test/unit/core/claude-provider.test.ts`、`src/test/unit/core/openai-provider.test.ts`、`llm-client-errors.test.ts`

**Interfaces:**
- Consumes: Task 3 的错误名约定（`RefusalError`、`UnsupportedError`）。
- Produces：
  - `claude.ts` 三个入口（`chat`、`chatStream`、`chatWithTools`）在以下情况调用 `onError`（非流式则 `throw`）：
    - `stop_reason === "refusal"` → `Object.assign(new Error("模型拒绝回答这个请求"), { name: "RefusalError" })`
    - `stop_reason === "max_tokens"` 且正文为空、没有工具调用 → `new Error("模型在思考阶段就用完了输出长度上限，没有产生回答")`
    - 流里出现 `{"type":"error","error":{"type":T,"message":M}}` → `new Error(\`${T}: ${M}\`)`
  - 流式的 `stop_reason` 取自 `message_delta` 事件的 `delta.stop_reason`。未知的内容块和增量类型（`thinking`、`thinking_delta`、`signature_delta` 等）一律忽略。
  - `openai.ts` 三处 `chat.completions.create` 的参数：`{ model, messages, stream?, tools?, max_completion_tokens: this.getMaxTokens() }`。

- [ ] **Step 1: 写失败的测试**

`claude-provider.test.ts`：`vi.mock("https")` 提供假的 `request(options, cb)`，返回带 `write` / `end` / `destroy` / `on` 的假请求对象；`write(body)` 时记下请求体，`end()` 后用一个 `EventEmitter` 假响应（`statusCode: 200`）调用 `cb`，再逐行发出测试给定的 SSE `data:` 行并 `emit("end")`。写一个辅助函数 `runStream(events: object[], method: "chatStream" | "chatWithTools")` 返回 `{ body, tokens, toolCalls, completed, error }`。

```ts
it("请求体只含允许的字段，默认输出上限 32000", async () => {
  const r = await runStream([{ type: "message_stop" }], "chatWithTools");
  expect(Object.keys(r.body).sort()).toEqual(["max_tokens", "messages", "model", "stream", "system", "tools"].sort());
  expect(r.body.max_tokens).toBe(32000);
});
it("先来思考块再来正文：只把正文交给调用方", async () => {
  const r = await runStream([
    { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "abc" } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "你好" } },
    { type: "content_block_stop", index: 1 },
    { type: "message_delta", delta: { stop_reason: "end_turn" } },
  ], "chatStream");
  expect(r.tokens.join("")).toBe("你好");
  expect(r.completed).toBe("你好");
  expect(r.error).toBeUndefined();
});
it("拒答当作错误，不显示成空回复", async () => {
  const r = await runStream([{ type: "message_delta", delta: { stop_reason: "refusal" } }], "chatStream");
  expect(r.completed).toBeUndefined();
  expect(r.error?.name).toBe("RefusalError");
});
it("只思考没出正文就到上限：给出原因", async () => {
  const r = await runStream([{ type: "message_delta", delta: { stop_reason: "max_tokens" } }], "chatStream");
  expect(r.error?.message).toContain("输出长度上限");
});
it("正文写到一半到上限：照常完成", async () => {
  const r = await runStream([
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "半句" } },
    { type: "message_delta", delta: { stop_reason: "max_tokens" } },
  ], "chatStream");
  expect(r.completed).toBe("半句");
});
it("流中途的 error 事件当作错误", async () => {
  const r = await runStream([{ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }], "chatStream");
  expect(r.error?.message).toBe("overloaded_error: Overloaded");
});
it("工具调用仍能解析", async () => {
  const r = await runStream([
    { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "tu_1", name: "read_file" } },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{\"path\":\"a.ts\"}" } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "tool_use" } },
  ], "chatWithTools");
  expect(r.toolCalls).toEqual([{ id: "tu_1", name: "read_file", arguments: { path: "a.ts" } }]);
});
```

`openai-provider.test.ts`：`vi.mock("openai")` 让默认导出的类的 `chat.completions.create` 是一个 `vi.fn()`，流式时返回一个只产出一个文本增量的异步迭代器。

```ts
it("发 max_completion_tokens，不发 max_tokens / temperature / top_p", async () => {
  await provider.setModel("gpt-6.2-sol").chatStream(messages, callbacks);
  const params = create.mock.calls[0][0];
  expect(params.max_completion_tokens).toBe(32000);
  for (const k of ["max_tokens", "temperature", "top_p"]) expect(params).not.toHaveProperty(k);
  expect(params.model).toBe("gpt-6.2-sol");
});
```

`llm-client-errors.test.ts` 追加：

```ts
it("带工具的请求落到不支持工具的模型：不调用供应商，报 unsupported", async () => {
  const onError = vi.fn();
  await client.chatStream({ model: "gpt-6.3-astra", messages, tools: [tool] }, { ...callbacks, onError }).catch(() => {});
  expect(openaiStream).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: "unsupported" }));
});
it("tools 是空数组时按普通聊天处理", async () => {
  await client.chatStream({ model: "gpt-6.3-astra", messages, tools: [] }, callbacks);
  expect(openaiStream).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: 运行，确认失败**（`max_tokens` 是 4096；拒答、上限、error 事件都被当成正常完成；OpenAI 发了 `temperature`）。
- [ ] **Step 3: 实现。** `claude.ts` 两个流解析器各加一个 `stopReason` 变量和上面三条判断；非流式 `chat()` 读 `result.data.stop_reason`（给 `request()` 的返回类型补上这个字段）。
- [ ] **Step 4: 运行** — 三个测试文件全绿；`npm test`；`npm run lint`。
- [ ] **Step 5: 提交** — `git commit -m "fix(ai): Claude 与 GPT 请求适配当前型号（输出上限、拒答、参数）"`

---

### Task 5: 关闭行内补全

**Files:**
- Modify: `src/main/ipc/ai-handlers.ts`
- Modify: `src/main/ipc/settings-handlers.ts`
- Modify: `src/renderer/components/CodeEditor.tsx`
- Modify: `src/renderer/components/SettingsView.tsx`
- Modify: `src/test/unit/ipc/ai-completion-stream.test.ts`
- Test: 同上，另加 `src/test/unit/components/SettingsView.test.tsx`（若已有同名测试则追加）

**Interfaces:**
- Consumes: Task 1 的 `isInlineCompletionAvailable()`、`DEFAULT_FAST_MODEL`、`getModel`。
- Produces：
  - `ai:completion`：不可用时返回 `{ success: false, error: "行内补全暂未开放" }`，不做任何其他事。
  - `ai:completion-stream`：`validateSender` 之后，不可用时 `sendToRenderer(event.sender, "ai:completion-stream-error", { requestId, error: "行内补全暂未开放" })` 并返回。
  - `ai:completion` 里“快模型和主模型同时请求”的整段逻辑和 `FAST_MODEL_TIMEOUT_MS` 删除，只留单模型路径；两个处理函数的默认模型改为 `DEFAULT_FAST_MODEL`。
  - `ai:completion-settings` 返回的 `enabled` 为 `isInlineCompletionAvailable() && (已保存的值 ?? false)`；`model` 为已保存的值在目录里则用它，否则 `DEFAULT_FAST_MODEL`。
  - `CodeEditor.tsx`：`isInlineCompletionAvailable()` 为 false 时不注册 Ghost Text 的补全提供者，`completionService.getCompletion` 的调用处直接返回空结果。
  - `SettingsView.tsx`：`isInlineCompletionAvailable()` 为 false 时不显示 `completion.` 开头的三项；`completion.model` 的选项改为从 `MODEL_CATALOG` 生成。

- [ ] **Step 1: 写失败的测试。** 在 `ai-completion-stream.test.ts` 顶部加：

```ts
const { completionAvailable } = vi.hoisted(() => ({ completionAvailable: { value: true } }));
vi.mock("../../../shared/models/catalog", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isInlineCompletionAvailable: (): boolean => completionAvailable.value,
}));
```

原有 7 条在 `value = true` 下保持不变（`beforeEach` 里重置为 true）。新增：

```ts
it("补全关闭时：流式接口不调用模型，回一条“暂未开放”", async () => {
  completionAvailable.value = false;
  await fire({ sender: mainSender }, request());
  expect(chatStream).not.toHaveBeenCalled();
  expect(mainSender.send).toHaveBeenCalledWith("ai:completion-stream-error", expect.objectContaining({ error: "行内补全暂未开放" }));
  expect(getActiveStreamCount()).toBe(0);
});
it("补全关闭时：非流式接口不调用模型", async () => {
  completionAvailable.value = false;
  const res = await listeners["ai:completion"]({ sender: mainSender }, request());
  expect(res).toEqual({ success: false, error: "行内补全暂未开放" });
  expect(chat).not.toHaveBeenCalled(); // 给假供应商加一个 chat: vi.fn()
});
it("补全开启时：非流式接口只调用一次模型（不再双模型竞速）", async () => {
  chat.mockResolvedValue("x");
  await listeners["ai:completion"]({ sender: mainSender }, request());
  expect(chat).toHaveBeenCalledTimes(1);
});
```

`SettingsView.test.tsx`：渲染后 `screen.queryByText("Code Completion")`、`"Completion Model"`、`"Completion Delay (ms)"` 都是 `null`，`"Font Size"` 存在。

- [ ] **Step 2: 运行，确认失败。**
- [ ] **Step 3: 实现。**
- [ ] **Step 4: 运行** — `npm test`；`npm run lint`。
- [ ] **Step 5: 提交** — `git commit -m "feat(ai): 暂时关闭行内补全，移除双模型竞速"`

---

### Task 6: 渲染进程改用模型目录，删除智能路由

**Files:**
- Delete: `src/core/ai/model-router.ts`
- Modify: `src/renderer/components/AIPanel/ModelPicker.tsx`（`MODELS` 由 `MODEL_CATALOG` 映射生成：`name ← label`、`provider ← family === "claude" ? "claude" : "openai"`、`toolCapable ← capabilities.tools`；导出名 `MODELS`、`TOOL_CAPABLE_MODELS`、`ModelInfo` 保持不变；分组标题只有 Claude、OpenAI）
- Modify: `src/renderer/components/AIPanel/UnifiedChatView.tsx`（`VISION_CAPABLE_MODELS` → `modelsWith("vision")`）
- Modify: `src/renderer/components/AIPanel/hooks/useChatEngine.ts`（上下文窗口取 `getModel(id)?.contextWindow ?? 200000`；视觉判断用 `modelsWith("vision")`；删除 `codesuc-*` 映射和“渠道类型: 特价代理”；`getModelInfoSuffix` 的服务商取 `PROVIDER_LABELS`；删除 `ModelRouter`、`useSmartRouting`、`setLastRoutingDecision` 的全部使用）
- Modify: `src/renderer/stores/useAIStore.ts`（`DEFAULT_MODEL = DEFAULT_CHAT_MODEL`；删除 `useSmartRouting`、`lastRoutingDecision` 及其 setter；从存储读出的每条对话的 `model`，以及任何把对话的 `model` 写回当前模型的地方，都过一遍 `resolveModelId`）
- Modify: `src/renderer/components/CodeEditor.tsx`（内联编辑的硬编码模型 → `DEFAULT_CHAT_MODEL`；删除 `completionModel` 属性的 Gemini 默认值）
- Modify: `src/renderer/components/GitPanel.tsx`、`src/renderer/services/completionService.ts`（→ `DEFAULT_FAST_MODEL`）
- Modify: `src/renderer/components/InlineChatWidget.tsx`、`src/core/review/codeReviewService.ts`、`src/renderer/config/app.ts`、`src/renderer/constants/index.ts`、`src/core/agent/composer.ts`、`src/core/agent/planner.ts`、`src/core/composer/planGenerator.ts`（→ `DEFAULT_CHAT_MODEL`）
- Modify: `src/types/index.ts`（`AIModel = string`）
- Test: `src/test/unit/components/ModelPicker.test.tsx`、`src/test/unit/stores/useAIStore-models.test.ts`

**Interfaces:**
- Consumes: Task 1 的全部导出。
- Produces: `MODELS: ModelInfo[]`、`TOOL_CAPABLE_MODELS: string[]`（来自目录）；`useAIStore` 不再有 `useSmartRouting`、`lastRoutingDecision`。

- [ ] **Step 1: 写失败的测试**

```ts
// ModelPicker.test.tsx
it("下拉框里正好是目录里的 7 个模型", () => {
  expect(MODELS.map((m) => m.id)).toEqual(MODEL_CATALOG.map((m) => m.id));
});
it("Agent 模式的白名单里没有 GPT", () => {
  expect(TOOL_CAPABLE_MODELS).toEqual(["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
});
it("打开下拉框能看到 Claude Sonnet 5.5 和 GPT-6.2 Sol，看不到 DeepSeek / Gemini / GLM", ...); // 渲染 <ModelPicker>，点击展开，按文本断言
it("传入白名单时只显示白名单里的模型", ...); // whitelist={TOOL_CAPABLE_MODELS} 时查不到 "GPT-6.2 Sol"

// useAIStore-models.test.ts
it("默认模型是 claude-sonnet-5-5", () => {
  expect(useAIStore.getState().model).toBe("claude-sonnet-5-5");
});
it("旧对话保存的是已删除的模型：读出来是默认模型", () => {
  // 先往 localStorage 写入一条 model 为 "deepseek-chat" 的对话（键名和结构照 useAIStore 的 saveConversations），
  // vi.resetModules() 后重新导入 store
  expect(store.getState().conversations[0].model).toBe("claude-sonnet-5-5");
});
it("切到这条旧对话后，当前模型不是旧 ID", ...); // 调用 store 里切换对话的 action，断言 getState().model 在目录里
```

- [ ] **Step 2: 运行，确认失败。**
- [ ] **Step 3: 实现**，按 Files 清单逐个改。
- [ ] **Step 4: 运行** — `npm test`；`npm run lint`；`npm run build`。
- [ ] **Step 5: 提交** — `git commit -m "refactor(ai): 界面与聊天引擎改用模型目录，删除智能路由"`

---

### Task 7: 清理没人用的旧文件和零散的模型名，加守卫测试

**Files:**
- Delete: “文件结构”一节列出的渲染进程旧文件和 `src/core/ai/completion-enhancer.ts`
- Modify: `src/renderer/components/index.ts`、`src/renderer/components/Settings/index.ts`、`src/renderer/utils/lazyComponents.ts`、`src/renderer/utils/preload.ts`（去掉对已删文件的导出和预加载）
- Modify: `src/core/ai/tokenizer.ts`、`src/renderer/workers/tokenWorker.ts`（按系列选编码：`gpt` → `o200k_base`，`claude` 和其他 → `cl100k_base`；删除 `glm` / `deepseek` 的判断）
- Modify: `src/core/ai/tools/schemas.ts`、`src/core/ai/tools/executor.ts`（`provider` 联合类型去掉 `"gemini"`，删除对应分支）
- Modify: `.env.example`（删除 Gemini、DeepSeek、GLM 三段；在文件顶部写一行“目前只支持 Claude 和 OpenAI”）
- Modify: 守卫测试指出的其余文件
- Test: `src/test/unit/shared/no-stray-model-ids.test.ts`

**Interfaces:**
- Consumes: 前面全部任务。

- [ ] **Step 1: 写失败的测试**

```ts
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../..");
// 模型名只允许出现在目录里；completion-config.ts 里的是本地开源补全模型的提示模板，不是供应商清单
const ALLOWED = new Set(["shared/models/catalog.ts", "core/ai/completion-config.ts"]);
const PATTERN = /claude-(fable|opus|sonnet|haiku)-[0-9]|gpt-[0-9]|gemini|deepseek|glm-[0-9]|codesuc|special-claude/i;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "test" ? [] : walk(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("模型名只出现在模型目录里", () => {
  it("src 下没有其他文件写死模型名或已删除的供应商名", () => {
    const offenders = walk(ROOT)
      .map((f) => relative(ROOT, f))
      .filter((f) => !ALLOWED.has(f))
      .flatMap((f) =>
        readFileSync(join(ROOT, f), "utf8").split("\n")
          .map((line, i) => (PATTERN.test(line) ? `${f}:${i + 1}: ${line.trim().slice(0, 80)}` : null))
          .filter((x): x is string => x !== null),
      );
    expect(offenders).toEqual([]);
  });
});
```

- [ ] **Step 2: 运行，确认失败** — Expected: FAIL，并列出剩余的位置（旧文件、`tokenizer.ts`、`tools/*`、注释等）。
- [ ] **Step 3: 清理。** 先删“文件结构”里的旧文件（逐个确认无导入者），再按守卫测试的输出处理其余位置：是代码就改成目录引用，是过时注释就删掉或改写。
- [ ] **Step 4: 运行** — 守卫测试通过；`npm test`；`npm run lint`（555 警告；删文件后警告数会下降，下降是允许的，把实际数字记进台账，**不要**去改 `--max-warnings`）；`npm run build`。
- [ ] **Step 5: 提交** — `git commit -m "chore(ai): 删除没人使用的旧界面和零散的模型名，加守卫测试"`

---

## 收尾（全部任务完成后）

- [ ] `npm run lint && npm test && npm run build` 在分支顶端全部通过，记录数字。
- [ ] 真实 Electron 冒烟：把 `docs/audits/evidence-2026-12-15/lab/` 复制到 scratchpad，运行 `APP_ROOT="<项目>" bash go.sh s30`，Expected：`chat reply streaming: true`、`ERRORBOX` 0 条。若实验脚本里写着旧模型名，只改实验脚本的副本。
- [ ] 整个分支交给一个全新的审查代理（最强模型）审查；Critical / Important 逐条先写失败测试再修。
- [ ] 向用户报告，并说明真实 Key 的冒烟要他在系统终端里做：在项目根目录建 `.env`，写 `MINDCODE_CLAUDE_API_KEY=…`（用中转站再加 `MINDCODE_CLAUDE_BASE_URL=…`），`npm start` 后各发一条聊天和一条 Agent 消息。
