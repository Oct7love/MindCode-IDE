# 第二期 A：供应商管理（Anthropic 官方 / OpenAI 官方 / 中转站）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**状态：待用户审阅。用户确认前不写任何代码。**

**Goal:** 用户在“设置 → 供应商”里添加一个供应商（类型、地址、API Key），它的模型就出现在模型下拉框里并能聊天；Key 加密保存、只在主进程里使用。

**Architecture:** 供应商的非敏感配置和加密后的 Key 分开存在用户数据目录；主进程按“供应商 id + 模型 ID”为每次请求新建一个协议客户端（Anthropic 格式沿用手写的 `claude.ts`，OpenAI 格式沿用 `openai.ts`）。渲染进程只拿到不含 Key 的供应商视图，用一个不透明的“模型键”（`供应商id::模型ID`）表示当前选择。

**Tech Stack:** Electron 30（`safeStorage`）、TypeScript、React 18、Zustand、Vitest；已安装的 `openai` 4.104.0；不新增依赖、不改 `package.json`。

**Spec:** `docs/superpowers/specs/2026-12-21-model-providers-design.md`（第 5.2–5.5 节；第 8 节和第 10 节优先于前文）

**范围：** 只做三种类型：Anthropic 官方、OpenAI 官方、中转站（Anthropic 格式或 OpenAI 格式）。Azure、AWS Bedrock 在第二期 B；GPT 的工具调用和图片输入、Claude 的思考块回传与思考摘要显示在第二期 C。所以本期结束时 GPT 仍然只能聊天。

**分支：** 从第一期的顶端新建 `feat/provider-management`。界面改造分支 `feat/ui-obsidian` 也会改 `ModelPicker.tsx`、`UnifiedChatView.tsx`、`useChatEngine.ts`、`SettingsView.tsx`；本计划把新界面放进新文件，对这四个文件只做下面列出的最小改动。谁先合并由用户定，后合并的一方变基。

## Global Constraints

- 不改 `package.json`、不新增依赖（用户在这个文件里有未提交的改动）。
- API Key 不得以明文出现在磁盘、日志、渲染进程或任何 IPC 返回值里。渲染进程只能拿到“是否已设置”和最后 4 位。
- `safeStorage` 不可用时拒绝保存 Key 并提示，**不退回明文**。
- 供应商配置只来自用户数据目录（`app.getPath("userData")`），不读取当前打开的工作区里的任何文件。
- 用户没有点击时，不向任何供应商地址发请求：没有启动探测、没有自动测试连接、没有自动拉模型列表。
- 出错不换模型、不换供应商；报错格式 `【供应商名 · 模型】原因`，不含 Key。
- 新增的 IPC 全部走 `src/main/ipc/_typed.ts`，处理函数第一句 `validateSender`；主进程向渲染进程推送只用 `sendToRenderer`。
- `src/main`、`src/core` 里的**值导入**用相对路径（`../../shared/...`），`import type` 可以用 `@shared/...`。
- 模型 ID 字面量只允许出现在 `src/shared/models/catalog.ts`（守卫测试 `no-stray-model-ids.test.ts`）；测试文件不受限。
- `npm run lint` 警告不得超过 555，不改 `--max-warnings`；新函数都写返回类型。
- 测试不发真实请求、不监听端口。真实 Key 的验证由用户在系统终端里做。
- 只在本机提交，不推送。提交只暂存本任务列出的文件，不用 `git add -A`；不暂存 `package.json`、`scripts/`、`docs/audits/`。
- 每条命令前：`export PATH=/opt/homebrew/opt/node@20/bin:$PATH`。

## Review Focus

1. **Claude 格式的中转站地址带 `/v1` 或结尾斜杠**（用户照中转站文档填 `https://relay.example/v1/`）：保存时规范化，请求发到 `…/v1/messages`，不能出现 `/v1/v1`。→ Task 1。
2. **两个供应商有同名模型**（官方和中转站都有同一个 Claude 型号）：请求发到选中的那个地址、用那个供应商的 Key，报错里写的是那个供应商的名字。→ Task 4。
3. **选中的供应商被删除或停用后重启**：改用默认模型并提示一次，不拿旧的键去请求。→ Task 7。
4. **`safeStorage` 不可用**：保存带 Key 的供应商失败并给出原因，磁盘上没有任何 Key；`.env` 里的 Key 本次运行仍可用。→ Task 2、Task 3。
5. **中转站的 `/models` 返回不是预期的东西**（HTML 登录页、401、没有 Claude / GPT 开头的模型、几百个模型）：给出可读的错误或空列表提示，用户仍能手动添加模型。→ Task 5。
6. **编辑供应商时 Key 输入框留空**：Key 保持不变；渲染进程任何时候都拿不到明文。→ Task 2、Task 10。

---

## 文件结构

| 文件 | 职责 |
|---|---|
| 新建 `src/shared/models/providers.ts` | 供应商的类型和纯函数：校验、地址规范化、模型键、能力判断、默认模型。两个进程共用，不含 Key |
| 新建 `src/main/providers/secret-box.ts` | `SecretBox` 接口和基于 `safeStorage` 的实现 |
| 新建 `src/main/providers/provider-store.ts` | 读写 `providers.json`（配置）和 `provider-keys.json`（密文）；`.env` 一次性导入 |
| 新建 `src/main/providers/provider-runtime.ts` | 把“供应商 id + 模型”解析成一次请求要用的客户端实例 |
| 新建 `src/main/providers/model-listing.ts` | `GET /models`（两种格式）和“测试连接” |
| 新建 `src/main/ipc/provider-handlers.ts` | `providers:*` 五个接口 |
| 修改 `src/core/ai/llm-client.ts` | 构造函数改收“解析函数”；排队和熔断按“供应商 + 模型”；报错写供应商名 |
| 修改 `src/core/ai/providers/claude.ts`、`openai.ts`、`base.ts` | 模型在构造时确定，去掉 `setModel` 的共享状态；OpenAI 客户端 `maxRetries: 0` |
| 修改 `src/main/ipc/ai-handlers.ts`、`src/main/index.ts`、`src/main/preload.ts`、`src/shared/types/ipc.ts` | 接入供应商存储；聊天接口带 `providerId`；去掉启动预热 |
| 新建 `src/renderer/stores/useProviderStore.ts` | 渲染端的供应商列表和增删改动作 |
| 新建 `src/renderer/stores/modelSelection.ts` | 模型选择的读写与校正（纯函数） |
| 修改 `src/renderer/stores/useAIStore.ts` | `model` 改存模型键；按模式持久化；供应商变化后校正 |
| 新建 `src/renderer/components/AIPanel/chatModelInfo.ts` | 聊天界面按模型键取模型信息、拆出请求目标 |
| 修改 `ModelPicker.tsx`、`UnifiedChatView.tsx`、`useChatEngine.ts`、`EmptyState.tsx` | 选项来自供应商列表并按供应商分组；请求带 `providerId` |
| 新建 `src/renderer/components/Settings/ProviderSettings.tsx`、`ProviderDialog.tsx`、`ProviderSettings.css` | 供应商列表和添加 / 编辑对话框 |
| 修改 `src/renderer/components/SettingsView.tsx` | 在设置页顶部渲染 `ProviderSettings` |

---

### Task 1: 供应商的共享类型与纯函数

**Files:**
- Create: `src/shared/models/providers.ts`
- Test: `src/test/unit/shared/providers.test.ts`

**Interfaces:**
- Consumes: `catalog.ts` 的 `ModelFamily`、`getModel`、`DEFAULT_CHAT_MODEL`、`DEFAULT_GPT_MODEL`。
- Produces（后面所有任务都用这些名字）：

```ts
export type ProviderKind = "anthropic" | "openai" | "relay";
export type ApiFormat = "anthropic" | "openai";
export interface ProviderModel { id: string; baseModel?: string; enabled: boolean }
export interface ProviderConfig {
  id: string; name: string; kind: ProviderKind; format: ApiFormat;
  baseUrl: string; enabled: boolean; models: ProviderModel[];
}
/** 渲染进程能看到的全部内容：没有 Key，只有是否已设置和最后 4 位 */
export interface ProviderView extends ProviderConfig { hasKey: boolean; keyLast4: string; source: "user" | "env" }
/** 新建或修改；id 为空表示新建；apiKey 为 undefined 表示不改 Key，空串表示清除 */
export interface ProviderDraft extends Omit<ProviderConfig, "id"> { id?: string; apiKey?: string }
export interface ModelDescriptor {
  key: string; providerId: string; providerName: string; modelId: string;
  family: ModelFamily; label: string; desc: string; contextWindow: number;
  capabilities: { tools: boolean; vision: boolean };
}
export const OFFICIAL_BASE_URLS: Record<ApiFormat, string>; // anthropic: https://api.anthropic.com，openai: https://api.openai.com/v1
export const KIND_LABELS: Record<ProviderKind, string>;     // "Anthropic 官方" / "OpenAI 官方" / "中转站"
export function formatOfKind(kind: ProviderKind, format: ApiFormat): ApiFormat; // 官方两种由 kind 决定，中转站用传入值
export function normalizeBaseUrl(format: ApiFormat, raw: string): string;
export function isHttpUrl(url: string): boolean;               // 只接受 http: 和 https:
export function baseUrlWarning(url: string): string | null;    // 明文 http 且不是本机地址时的提醒文字
export function familyOfModelId(id: string): ModelFamily | undefined;
export function filterListedModels(ids: string[]): string[];
export function validateDraft(draft: ProviderDraft, others: ProviderConfig[]): string[];
export function modelKey(providerId: string, modelId: string): string;       // `${providerId}::${modelId}`
export function parseModelKey(key: string): { providerId: string; modelId: string } | null;
export function describeModels(providers: ProviderView[]): ModelDescriptor[];  // 只含启用的供应商里启用的模型，按供应商顺序
export function describeModel(providers: ProviderView[], key: string): ModelDescriptor | undefined;
export function defaultModelKey(providers: ProviderView[], need?: { tools?: boolean }): string | null;
export function reconcileModelKey(providers: ProviderView[], key: string | null, need?: { tools?: boolean }): { key: string | null; replaced: boolean };
/** “获取模型列表”和“测试连接”的结果；error 是给用户看的中文，Key 已打码 */
export interface ModelListResult { ok: boolean; models: string[]; total: number; error?: string }
```

规则（规格没有逐条写、这里定下来的）：
- `normalizeBaseUrl`：去掉首尾空白和结尾的 `/`；Anthropic 格式再去掉结尾的 `/v1`（`claude.ts` 自己拼 `/v1/messages`）；OpenAI 格式原样保留（官方地址本身带 `/v1`）。空串返回该格式的官方地址。
- `isHttpUrl`：能被 `new URL` 解析且协议是 `http:` 或 `https:`。`file:`、`javascript:` 等一律不接受。
- `baseUrlWarning`：协议是 `http:` 且主机不是 `localhost`、`127.0.0.1`、`[::1]` 时，返回“这个地址不是 https，API Key 会以明文发送，只在你信任的网络里使用”；否则返回 `null`。**只提醒、不阻止**（自建在局域网里的中转站常常只有 http）。
- `familyOfModelId`：目录里有就用目录的系列；否则按前缀，`claude-` 开头是 `claude`，`gpt-` 开头是 `gpt`；其余 `undefined`。
- 模型的系列、显示名、上下文长度、能力按 `baseModel ?? id` 查目录。目录外的模型：显示名用 ID，`desc` 为空，上下文长度 200000；Claude 系列 `tools` 和 `vision` 为 true，GPT 系列都为 false（GPT 的工具和图片在第二期 C 才实现）。
- `filterListedModels`：只留能判断出系列的 ID，去重，按字母序。
- `validateDraft` 返回中文错误列表：名称为空；名称与别的供应商重名；地址不被 `isHttpUrl` 接受（“接口地址必须以 http:// 或 https:// 开头”）；Anthropic / OpenAI 官方类型的 `format` 与类型不符；模型列表里有重复 ID 或判断不出系列的 ID；新建时没有填 Key。
- `defaultModelKey`：在 `describeModels` 的结果里（`need.tools` 时先筛 `capabilities.tools`），先找模型 ID 或 `baseModel` 等于 `DEFAULT_CHAT_MODEL` 的第一个，没有就取第一个 Claude 系列的，再没有取第一个；空列表返回 `null`。
- `reconcileModelKey`：`key` 能被 `describeModel` 找到（且满足 `need`）就原样返回、`replaced: false`；否则返回 `defaultModelKey` 的结果，`replaced` 为 `key !== null`。

- [ ] **Step 1: 写失败的测试** `src/test/unit/shared/providers.test.ts`，至少包含这些断言：

```ts
// 地址规范化（Review Focus 1）
expect(normalizeBaseUrl("anthropic", " https://relay.example/v1/ ")).toBe("https://relay.example");
expect(normalizeBaseUrl("anthropic", "https://relay.example/api/")).toBe("https://relay.example/api");
expect(normalizeBaseUrl("openai", "https://relay.example/v1/")).toBe("https://relay.example/v1");
expect(normalizeBaseUrl("anthropic", "")).toBe("https://api.anthropic.com");
// 只接受 http / https；明文 http 且不是本机地址时给出提醒
expect(isHttpUrl("https://relay.example")).toBe(true);
expect(isHttpUrl("file:///etc/passwd")).toBe(false);
expect(isHttpUrl("javascript:alert(1)")).toBe(false);
expect(baseUrlWarning("https://relay.example")).toBeNull();
expect(baseUrlWarning("http://127.0.0.1:3000/v1")).toBeNull();
expect(baseUrlWarning("http://192.168.1.20:3000")).toContain("明文");
// 系列与过滤
expect(familyOfModelId("claude-opus-5-5-20261101")).toBe("claude");
expect(familyOfModelId("deepseek-chat")).toBeUndefined();
expect(filterListedModels(["gpt-6.2-sol", "text-embedding-3-small", "claude-x", "gpt-6.2-sol"])).toEqual(["claude-x", "gpt-6.2-sol"]);
// 模型键：模型 ID 里可以有 "/" 和 "::"
expect(parseModelKey(modelKey("p1", "anthropic/claude-x::beta"))).toEqual({ providerId: "p1", modelId: "anthropic/claude-x::beta" });
expect(parseModelKey("no-separator")).toBeNull();
```

  以及：`describeModels` 跳过停用的供应商和停用的模型；同名模型在两个供应商下得到两个不同的键、各带各的 `providerName`；目录外的 Claude 模型 `tools` 为 true、GPT 模型为 false；`defaultModelKey` 的三级顺序和 `need.tools`；`reconcileModelKey` 的两种结果；`validateDraft` 的每一条错误各一个用例。

- [ ] **Step 2: 运行，确认失败**

Run: `npx vitest run src/test/unit/shared/providers.test.ts`
Expected: FAIL，找不到 `../../../shared/models/providers`

- [ ] **Step 3: 实现 `src/shared/models/providers.ts`**（上面的导出和规则）

- [ ] **Step 4: 运行，确认通过；`npm run lint` 退出 0**

- [ ] **Step 5: 提交**

```bash
git add src/shared/models/providers.ts src/test/unit/shared/providers.test.ts
git commit -m "feat(providers): 供应商的共享类型、校验与模型键"
```

---

### Task 2: Key 加密与供应商存储（主进程）

**Files:**
- Create: `src/main/providers/secret-box.ts`、`src/main/providers/provider-store.ts`
- Test: `src/test/unit/main/provider-store.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `ProviderConfig`、`ProviderView`、`ProviderDraft`、`validateDraft`、`normalizeBaseUrl`、`formatOfKind`。
- Produces:

```ts
// secret-box.ts
export interface SecretBox { isAvailable(): boolean; encrypt(plain: string): string; decrypt(encoded: string): string } // encoded 是 base64
export function createSafeStorageBox(): SecretBox; // 包装 electron 的 safeStorage；只有这个函数导入 electron

// provider-store.ts（不导入 electron，目录和 SecretBox 都由调用方传入）
export class ProviderStoreError extends Error { constructor(public readonly reasons: string[]) }
export class ProviderStore {
  constructor(dir: string, box: SecretBox);
  list(): ProviderView[];
  getConfig(id: string): ProviderConfig | undefined;
  /** 只给主进程里发请求的代码用 */
  getKey(id: string): string | null;
  save(draft: ProviderDraft): ProviderView;   // 校验不过抛 ProviderStoreError
  remove(id: string): void;
  hasFile(): boolean;
}
```

行为：
- 文件：`<dir>/providers.json`（`{ version: 1, providers: ProviderConfig[] }`）和 `<dir>/provider-keys.json`（`{ [id]: base64 密文 }`）。两个文件都用 `0o600` 写入，先写临时文件再改名。
- `save`：先 `validateDraft`；地址用 `normalizeBaseUrl` 规范化后保存；新建时 `id` 用 `crypto.randomUUID()`。`apiKey` 为非空字符串时：`box.isAvailable()` 为 false 就抛 `ProviderStoreError(["这台电脑的系统钥匙串不可用，无法安全保存 API Key"])`，**不写任何文件**；否则加密后写入。`apiKey === ""` 清除 Key；`undefined` 保持原样。
- `list` 的 `keyLast4`：解密后取最后 4 位；Key 短于 8 位时返回空串（避免暴露大部分内容）。解密失败时 `hasKey: false`。`source` 恒为 `"user"`（`"env"` 见 Task 3）。
- `remove`：同时删掉对应的密文。
- 文件损坏（不是 JSON、结构不对）时当作空列表，并把坏文件改名为 `providers.json.bad-<时间戳>`，不覆盖。

- [ ] **Step 1: 写失败的测试**（用临时目录和一个假的 `SecretBox`：`encrypt` 返回 `Buffer.from("enc:" + s).toString("base64")`）

```ts
it("保存后磁盘上找不到明文 Key（Review Focus 4、6）", () => {
  const view = store.save({ ...draft, apiKey: "sk-test-PLAINTEXT-1234" });
  const disk = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
  expect(disk).not.toContain("sk-test-PLAINTEXT-1234");
  expect(view).toMatchObject({ hasKey: true, keyLast4: "1234" });
  expect(JSON.stringify(view)).not.toContain("PLAINTEXT");
  expect(store.getKey(view.id)).toBe("sk-test-PLAINTEXT-1234");
});
it("钥匙串不可用：保存带 Key 的供应商失败，磁盘上什么都没写", () => { /* isAvailable 返回 false；expect(fs.readdirSync(dir)).toEqual([]) */ });
it("编辑时 apiKey 为 undefined：Key 不变；为空串：Key 被清除", () => {});
it("地址保存前被规范化", () => { /* https://relay.example/v1/ + anthropic → https://relay.example */ });
it("校验不过时抛 ProviderStoreError 并带中文原因，不写文件", () => {});
it("删除供应商同时删除密文", () => {});
it("文件权限是 600", () => { /* (fs.statSync(file).mode & 0o777) === 0o600 */ });
it("providers.json 损坏：当作空列表，坏文件改名保留", () => {});
it("重新打开（新建 ProviderStore 指向同一目录）能读回供应商和 Key", () => {});
```

- [ ] **Step 2: 运行，确认失败**（找不到模块）

Run: `npx vitest run src/test/unit/main/provider-store.test.ts`

- [ ] **Step 3: 实现两个文件**

- [ ] **Step 4: 运行，确认通过；`npm run lint` 退出 0**

- [ ] **Step 5: 提交**

```bash
git add src/main/providers/secret-box.ts src/main/providers/provider-store.ts src/test/unit/main/provider-store.test.ts
git commit -m "feat(providers): 供应商存储，Key 用系统钥匙串加密"
```

---

### Task 3: `.env` 一次性导入

**Files:**
- Modify: `src/main/providers/provider-store.ts`
- Test: `src/test/unit/main/provider-env-import.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `ProviderStore`；`src/core/ai/config.ts` 的 `AIConfig` 类型（只用类型）。
- Produces:

```ts
export interface EnvProviders { claude: { apiKey: string; baseUrl: string }; openai: { apiKey: string; baseUrl: string } }
export const ENV_PROVIDER_IDS = { claude: "anthropic-env", openai: "openai-env" } as const;
// ProviderStore 新增：
/** 返回导入的个数。只在还没有 providers.json 时导入 */
importFromEnv(env: EnvProviders): number;
```

行为：
- 只在 `hasFile()` 为 false 时做事；做完后（即使一个都没导入）写出 `providers.json`，所以只发生一次。
- 每个有 Key 的系列导入一个供应商，id 用 `ENV_PROVIDER_IDS`。地址的主机是官方主机（`api.anthropic.com` / `api.openai.com`）时类型是官方、名称是“Anthropic 官方”/“OpenAI 官方”；否则类型是 `relay`、名称是“中转站（从 .env 导入）”，格式按系列。模型列表是目录里该系列的全部型号，全部启用。
- **钥匙串不可用时**：不写任何文件、返回 0；`list()` 和 `getKey()` 改为返回只在内存里的这两个供应商（`source: "env"`、`hasKey: true`、`keyLast4` 照常），这样 `.env` 本次运行仍可用；`save` / `remove` 对 `source: "env"` 的供应商抛 `ProviderStoreError(["这个供应商来自 .env，请直接修改 .env 文件"])`。

- [ ] **Step 1: 写失败的测试**

```ts
it("列表为空且 .env 里有 Claude 的 Key：导入成“Anthropic 官方”，Key 进了加密存储", () => {});
it("地址不是官方主机：导入成中转站，格式按系列", () => {});
it("只导入一次：第二次调用返回 0，用户删掉导入的供应商后重启不会再出现", () => {});
it("已经有 providers.json（哪怕是空列表）时不导入", () => {});
it("两个 Key 都没有：返回 0，仍写出空的 providers.json", () => {});
it("钥匙串不可用：不写文件，本次运行里两个 env 供应商可用但不能编辑", () => {});
```

- [ ] **Step 2: 运行，确认失败**（`importFromEnv` 不存在）
- [ ] **Step 3: 实现**
- [ ] **Step 4: 运行，确认通过**
- [ ] **Step 5: 提交**

```bash
git add src/main/providers/provider-store.ts src/test/unit/main/provider-env-import.test.ts
git commit -m "feat(providers): 首次启动把 .env 里的 Key 导入为供应商"
```

---

### Task 4: 按“供应商 + 模型”路由，每次请求新建客户端

**Files:**
- Create: `src/main/providers/provider-runtime.ts`
- Modify: `src/core/ai/llm-client.ts`、`src/core/ai/providers/base.ts`、`claude.ts`、`openai.ts`、`src/shared/types/ai.ts`
- Test: `src/test/unit/main/provider-runtime.test.ts`；修改 `src/test/unit/core/llm-client-errors.test.ts`、`llm-client-abort.test.ts`、`claude-provider.test.ts`、`openai-provider.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `describeModel`、`modelKey`、`familyOfModelId`；Task 2 的 `ProviderStore`。
- Produces:

```ts
// llm-client.ts
export interface RequestTarget {
  provider: AIProvider;       // 已经绑定好模型的新实例
  providerId: string;
  providerName: string;       // 用户起的名字，写进报错
  model: string;              // 发给接口的模型 ID
  capabilities: { tools: boolean; vision: boolean };
  secrets: string[];          // 这个供应商的 Key，用来打码
}
export type TargetInfo = Pick<RequestTarget, "providerId" | "providerName" | "model" | "secrets">;
export type TargetResolver = (req: { providerId?: string; model: string }) => RequestTarget | LLMError;
export interface LLMRequest { providerId?: string; model: string; /* 其余不变 */ }
export interface LLMResponse { /* 原有字段不变 */ target?: TargetInfo }   // 解析失败时没有
export class LLMClient { constructor(resolve: TargetResolver) }
export function getUserFriendlyError(error: LLMError, ctx: { providerName: string; model: string; secrets?: string[] }): string;
// LLMStreamCallbacks：onComplete(text, info: TargetInfo)；onError(error, info: TargetInfo | undefined)
// getStats() 不再返回 configured（LLMClient 已不知道系列），breakers 的键是 `${providerId}::${model}`

// provider-runtime.ts
export function createTargetResolver(store: ProviderStore): TargetResolver;
```

行为：
- `AIProvider` 接口删掉 `setModel`；`BaseAIProvider` 删掉 `runtimeModel`，模型只来自构造参数 `config.model`。两个供应商类的 `name` 仍是 `"claude" | "openai"`（表示协议）。
- `OpenAIProvider` 构造客户端时加 `maxRetries: 0`（SDK 默认会自己重试 2 次，和“重试次数由 LLMClient 管”冲突）。
- `createTargetResolver`：
  - 带 `providerId`：供应商不存在或已停用 → `{ type: "unknown", message: "这个供应商已被删除或停用，请重新选择模型" }`；模型不在它启用的列表里 → `"这个供应商没有启用模型 <id>"`。
  - 不带 `providerId`（提交信息、行内编辑等只带模型 ID 的内部调用）：按顺序找第一个启用的、有这个模型 ID 的供应商；再找 `baseModel` 等于它的；再退到 `defaultModelKey(list)`；一个启用的模型都没有 → `{ type: "no_key", message: "" }`。
  - 没有 Key → `no_key`。
  - Anthropic 格式建 `ClaudeProvider({ apiKey, baseUrl, model })`，OpenAI 格式建 `OpenAIProvider({ apiKey, baseUrl, model })`，**每次调用都新建**。
- `LLMClient`：`resolveProvider` 换成调用 `resolve`；排队和熔断的键用 `${providerId}::${model}`；带工具的请求按 `target.capabilities.tools` 判断；`chat()` 和 `chatStream()` 不再调用 `setModel`。
- `getUserFriendlyError`：前缀用 `ctx.providerName`。`no_key` 的原因改为“这个供应商还没有填 API Key，请到“设置 → 供应商”里填写”；解析不出供应商（`providerName` 为空）时整句是“还没有可用的供应商，请到“设置 → 供应商”里添加”，不带前缀。删除 `KEY_ENV`、`FAMILY_NAMES`、`noKeyReason`。

- [ ] **Step 1: 写失败的测试** `provider-runtime.test.ts`（用 Task 2 测试里的假 `SecretBox` 和临时目录；`vi.mock` 掉两个供应商类，只记录构造参数）

```ts
it("两个供应商有同名模型：按 providerId 选，地址和 Key 都是那一个的（Review Focus 2）", () => {});
it("每次解析得到新的实例，模型在构造时确定", () => { /* 连续两次不同模型，expect(a.provider).not.toBe(b.provider) */ });
it("供应商已停用 / 已删除 / 模型未启用：返回可读的错误，不构造客户端", () => {});
it("不带 providerId：先按模型 ID 找，再按 baseModel 找，最后用默认模型", () => {});
it("没有任何启用的模型：no_key", () => {});
it("中转站 + Anthropic 格式用 ClaudeProvider，+ OpenAI 格式用 OpenAIProvider", () => {});
```

  在 `llm-client-errors.test.ts` 里：把构造方式换成测试内的小工具 `resolverFor(map)`（按目录系列从 Map 里取供应商，行为与现在的路由相同），原有用例保持通过；新增：

```ts
it("报错前缀是供应商的名字", () => {
  expect(getUserFriendlyError({ type: "auth", message: "", retryable: false }, { providerName: "我的中转站", model: "claude-sonnet-5-5" }))
    .toBe("【我的中转站 · claude-sonnet-5-5】API Key 无效或没有权限");
});
it("同一个模型在两个供应商下各自排队、各自熔断", () => {});
it("没有可用的供应商时提示去设置里添加", () => {});
```

  原来断言 `.env` 文案和 `getStats().configured` 的用例删掉（这两样本任务移除）。

- [ ] **Step 2: 运行，确认新用例失败**

Run: `npx vitest run src/test/unit/main/provider-runtime.test.ts src/test/unit/core`

- [ ] **Step 3: 实现**（先改 `llm-client.ts` 和三个供应商文件，再写 `provider-runtime.ts`）

- [ ] **Step 4: 运行 `npx vitest run src/test/unit/core src/test/unit/main`，确认通过**
  这时 `ai-handlers.ts` 还在用旧的构造方式，`npm run lint` 的类型检查会报错——在 Task 6 接上。为了让每次提交都能通过检查，本任务在 `ai-handlers.ts` 里做最小改动：`getLLMClient()` 用一个临时的解析函数，按系列从环境变量建客户端（等同现状）；`ai-stats` 的 `configured` 改在这个文件里按环境变量算出来（渲染端在 Task 8 之前还在用它）。Task 6 把两处都换成基于存储的实现。

- [ ] **Step 5: `npm run lint` 退出 0，`npm test` 全部通过，提交**

```bash
git add src/main/providers/provider-runtime.ts src/core/ai/llm-client.ts src/core/ai/providers/base.ts src/core/ai/providers/claude.ts src/core/ai/providers/openai.ts src/shared/types/ai.ts src/main/ipc/ai-handlers.ts src/test/unit/main/provider-runtime.test.ts src/test/unit/core
git commit -m "refactor(ai): 按“供应商 + 模型”解析请求目标，每次请求新建客户端"
```

---

### Task 5: 拉取模型列表与测试连接（主进程）

**Files:**
- Create: `src/main/providers/model-listing.ts`
- Test: `src/test/unit/main/model-listing.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `ApiFormat`、`ModelListResult`、`filterListedModels`；`llm-client.ts` 的 `classifyError`、`redactSecrets`。
- Produces:

```ts
export type FetchLike = (url: string, init: { method: "GET"; headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
export interface ListTarget { format: ApiFormat; baseUrl: string; apiKey: string }
export function listModels(target: ListTarget, fetchImpl: FetchLike): Promise<ModelListResult>;
/** 生产环境用的实现：Node 的 http / https 模块（和 claude.ts 一样），不用全局 fetch，这样无窗口冒烟脚本能拦到请求 */
export const nodeHttpFetch: FetchLike;
```

行为：
- 请求（官方文档核实见规格第 10 节）：
  - Anthropic 格式：`GET {baseUrl}/v1/models?limit=1000`，头 `x-api-key`、`anthropic-version: 2023-06-01`。
  - OpenAI 格式：`GET {baseUrl}/models`，头 `Authorization: Bearer <key>`。
- 15 秒超时（`AbortSignal.timeout(15000)`）。响应体最多读 2 MB，超过当作错误。
- 解析 `data` 数组里每项的 `id`；`models` 是 `filterListedModels` 之后的结果，`total` 是过滤前的个数。
- `error` 是一句中文，Key 已打码：401 / 403 →“API Key 无效或没有权限”；404 →“这个地址没有模型列表接口，可以手动添加模型”；响应不是 JSON 或没有 `data` 数组 →“接口返回的不是模型列表：<原文前 120 个字符>”；超时 / 网络错误按 `classifyError` 的中文原因。
- 成功但过滤后为空：`ok: true`、`models: []`，由界面提示“没有找到 Claude 或 GPT 开头的模型，可以手动添加”。
- “测试连接”就是调用 `listModels`，`ok` 为 true 即通过。本期三种类型都有模型列表接口，不发计费请求。

- [ ] **Step 1: 写失败的测试**（`fetchImpl` 用假函数）

```ts
it("Anthropic 格式：请求地址和头正确", () => { /* url === "https://relay.example/v1/models?limit=1000"，headers["x-api-key"] === key */ });
it("OpenAI 格式：请求地址和头正确", () => { /* url === "https://relay.example/v1/models"，headers.Authorization === "Bearer " + key */ });
it("只保留 Claude / GPT 开头的模型，total 是过滤前的个数", () => {});
it("401：提示 Key 无效，不含 Key 原文", () => {});
it("返回 HTML 登录页：提示不是模型列表并带原文开头（Review Focus 5）", () => {});
it("404：提示可以手动添加", () => {});
it("超时：提示请求超时", () => {});
it("没有 Claude / GPT 模型：ok 为 true、列表为空", () => {});
it("报错原文里带着 Key 时被打码", () => {});
it("响应体超过 2 MB：当作错误，不继续读", () => {});
```

  `nodeHttpFetch` 本身不单测（它只是 `http` / `https.request` 的薄封装），由 Task 12 的冒烟覆盖。

- [ ] **Step 2: 运行，确认失败** — `npx vitest run src/test/unit/main/model-listing.test.ts`
- [ ] **Step 3: 实现**
- [ ] **Step 4: 运行，确认通过；`npm run lint` 退出 0**
- [ ] **Step 5: 提交**

```bash
git add src/main/providers/model-listing.ts src/test/unit/main/model-listing.test.ts
git commit -m "feat(providers): 拉取模型列表与测试连接"
```

---

### Task 6: IPC 与预加载；聊天接口带 `providerId`；去掉启动预热

**Files:**
- Create: `src/main/ipc/provider-handlers.ts`
- Modify: `src/shared/types/ipc.ts`、`src/main/preload.ts`、`src/main/ipc/ai-handlers.ts`、`src/main/ipc/index.ts`、`src/main/index.ts`、`src/core/ai/request-optimizer.ts`
- Test: `src/test/unit/ipc/provider-handlers.test.ts`；修改 `type-safety.test.ts`（通道数 96 → 101）、`ai-chat-stream-errors.test.ts`、`ai-completion-stream.test.ts`

**Interfaces:**
- Consumes: Task 2–5 的全部产出。
- Produces（新增 5 个 invoke 通道）：

```ts
"providers:list":         { params: [];                                     result: ProviderView[] };
"providers:save":         { params: [ProviderDraft];                        result: { ok: true; provider: ProviderView } | { ok: false; errors: string[] } };
"providers:delete":       { params: [string];                               result: { ok: boolean; errors?: string[] } };
"providers:fetch-models": { params: [ProviderDraft];                        result: ModelListResult };
"providers:test":         { params: [ProviderDraft];                        result: ModelListResult };
```

```ts
// preload.ts
providers: {
  list: () => typedInvoke("providers:list"),
  save: (draft: ProviderDraft) => typedInvoke("providers:save", draft),
  remove: (id: string) => typedInvoke("providers:delete", id),
  fetchModels: (draft: ProviderDraft) => typedInvoke("providers:fetch-models", draft),
  test: (draft: ProviderDraft) => typedInvoke("providers:test", draft),
},
// ai.chat / chatStream / chatStreamWithTools 各加一个可选的末位参数 opts?: { providerId?: string }
// "ai-chat"、"ai-chat-stream"、"ai-chat-stream-with-tools" 的载荷各加 providerId?: string
// StreamCompleteData 和 AIChatResult 各加 providerId?: string
```

```ts
// 注册方式：存储由 index.ts 创建后传入，处理函数文件不导入 electron 的 app / safeStorage
export function registerProviderHandlers(ctx: IPCContext, store: ProviderStore): void;
export function registerAIHandlers(ctx: IPCContext, store: ProviderStore): void;
```

行为：
- 五个处理函数第一句都是 `if (!validateSender(event, ctx)) …`，非主窗口返回空列表或 `{ ok: false, errors: ["无权访问"] }`。
- `providers:fetch-models` 和 `providers:test` 接收表单当前内容：`draft.apiKey` 有值就用它；没有且 `draft.id` 存在就用已保存的 Key；都没有 → `{ ok: false, models: [], total: 0, error: "请先填写 API Key" }`。地址先 `normalizeBaseUrl`，不被 `isHttpUrl` 接受就直接返回错误、不发请求。`fetchImpl` 用 Task 5 的 `nodeHttpFetch`。
- `ai-handlers.ts`：`getLLMClient()` 用 `createTargetResolver(store)`；删除 `getProviders`、对 `defaultAIConfig` 的引用、Task 4 的临时解析函数；`ai-stats` 的 `configured` 改为“是否有启用的、带 Key 的、含该系列模型的供应商”（Task 8 删除这个字段）；`friendlyError` 用回调和返回值里的 `TargetInfo`（`providerName`、`secrets`）；三个聊天处理函数把 `providerId` 传给 `LLMClient`；`ai-chat` 补上 `validateSender`。补全两个接口（关闭中）改为通过解析函数取目标。
- `index.ts`：`app.whenReady` 里、注册处理函数之前：`const providerStore = new ProviderStore(app.getPath("userData"), createSafeStorageBox()); providerStore.importFromEnv({ claude: defaultAIConfig.claude, openai: defaultAIConfig.openai });`。
- 删除启动预热：`index.ts` 里的 `warmupAIProviders()` 调用、`ai-handlers.ts` 的 `warmupAIProviders`、`request-optimizer.ts` 里的 `warmupConnections` / `warmupEndpoints` 和模块底部的 `setTimeout`。原因：它总是去连官方地址，而用户可能只用中转站；规格的反目标要求“用户什么都没点就不向供应商发请求”。

- [ ] **Step 1: 写失败的测试** `provider-handlers.test.ts`（沿用 `ai-chat-stream-errors.test.ts` 的 `electron` 假模块写法，存储用临时目录 + 假 `SecretBox`，全局 `fetch` 用 `vi.stubGlobal`）

```ts
it("非主窗口调用任何 providers:* 接口都被拒绝，且不触发 fetch", () => {});
it("providers:list 的返回值里搜不到 Key 原文", () => { /* JSON.stringify(result) 不含保存时用的 Key */ });
it("providers:save 校验不过：返回 errors，不抛异常", () => {});
it("providers:test 用表单里的新 Key；表单没填时用已保存的 Key；都没有时不发请求", () => {});
it("providers:test 的地址不是 http / https：不发请求，返回原因", () => {});
```

  在 `ai-chat-stream-errors.test.ts` 里新增：

```ts
it("聊天请求带 providerId 时发到那个供应商；报错前缀是它的名字", () => {});
```

  `contract-registry.test.ts` 不用改，它会自动要求新通道在三处一致。

- [ ] **Step 2: 运行，确认失败**

Run: `npx vitest run src/test/unit/ipc`

- [ ] **Step 3: 实现**

- [ ] **Step 4: 运行 `npm run lint`、`npm test`，确认通过**（`type-safety.test.ts` 的 invoke 通道数改为 101）

- [ ] **Step 5: 提交**

```bash
git add src/main/ipc/provider-handlers.ts src/main/ipc/ai-handlers.ts src/main/ipc/index.ts src/main/index.ts src/main/preload.ts src/shared/types/ipc.ts src/core/ai/request-optimizer.ts src/test/unit/ipc
git commit -m "feat(providers): 供应商接口与预加载；聊天请求按供应商路由；去掉启动预热"
```

---

### Task 7: 渲染端的供应商列表与模型选择的纯逻辑

**Files:**
- Create: `src/renderer/stores/useProviderStore.ts`、`src/renderer/stores/modelSelection.ts`
- Test: `src/test/unit/stores/useProviderStore.test.ts`、`src/test/unit/stores/modelSelection.test.ts`

本任务只加新文件，应用行为不变（渲染端这时仍然只发模型 ID，主进程按 Task 4 的规则挑供应商）。

**Interfaces:**
- Consumes: Task 1 的 `ProviderView`、`ProviderDraft`、`describeModel`、`reconcileModelKey`；Task 6 的 `window.mindcode.providers`。
- Produces:

```ts
// useProviderStore.ts
interface ProviderState {
  providers: ProviderView[]; loaded: boolean;
  refresh(): Promise<void>;
  save(draft: ProviderDraft): Promise<{ ok: true } | { ok: false; errors: string[] }>;
  remove(id: string): Promise<{ ok: boolean; errors?: string[] }>;
}
export const useProviderStore: UseBoundStore<StoreApi<ProviderState>>;

// modelSelection.ts —— 纯函数，存的是“模型键”（Task 1 的 modelKey），空串表示还没有可用的模型
export type ModeKey = "chat" | "plan" | "agent" | "debug";
export type ModelSelection = Record<ModeKey, string>;
export const MODEL_SELECTION_STORAGE_KEY = "mindcode.modelByMode";
export const EMPTY_SELECTION: ModelSelection;
export function loadSelection(storage: Pick<Storage, "getItem">): ModelSelection;      // 读不到或格式不对返回 EMPTY_SELECTION
export function saveSelection(storage: Pick<Storage, "setItem">, selection: ModelSelection): void;
/** notice：有选择被替换时给用户看一次的提示，否则为 null */
export function reconcileSelection(providers: ProviderView[], selection: ModelSelection): { selection: ModelSelection; notice: string | null };
```

行为：
- `useProviderStore.save` / `remove` 成功后自动 `refresh`。模块加载时调用一次 `refresh()`（`window.mindcode?.providers` 不存在时保持空列表、`loaded` 为 true）。
- `reconcileSelection`：对四种模式各调用 `reconcileModelKey(providers, 当前键或 null, mode === "agent" ? { tools: true } : undefined)`；有任何一个 `replaced` 为 true 时，`notice` 是“原来选的模型所在的供应商已不可用，已切换为 <新模型的显示名> · <供应商名>”（用聊天模式的新模型）；没有可用模型时键为空串、`notice` 为 `null`。

- [ ] **Step 1: 写失败的测试**

```ts
it("供应商加载后，四种模式得到默认模型键；Agent 模式的必须支持工具", () => {});
it("保存的选择仍然有效时原样保留，不提示", () => {});
it("选中的供应商被删除：换成默认并给出提示（Review Focus 3）", () => {});
it("选中的供应商被停用：同上", () => {});
it("一个启用的模型都没有：键为空串，不提示", () => {});
it("saveSelection 之后 loadSelection 能读回", () => {});
it("存储里是坏数据（不是 JSON、缺字段、值不是字符串）：当作没有保存过", () => {});
it("useProviderStore.save 成功后刷新列表；失败时返回主进程给的原因", () => {});
```

- [ ] **Step 2: 运行，确认失败** — `npx vitest run src/test/unit/stores`
- [ ] **Step 3: 实现**
- [ ] **Step 4: 运行，确认通过；`npm run lint` 退出 0**
- [ ] **Step 5: 提交**

```bash
git add src/renderer/stores/useProviderStore.ts src/renderer/stores/modelSelection.ts src/test/unit/stores/useProviderStore.test.ts src/test/unit/stores/modelSelection.test.ts
git commit -m "feat(providers): 渲染端的供应商列表与模型选择的校正逻辑"
```

---

### Task 8: 模型下拉框按供应商分组；聊天界面按模型键工作

`useAIStore` 里 `model` 的含义从“模型 ID”变成“模型键”，所有读它的地方必须在同一次提交里改完，所以这个任务比较大。

**Files:**
- Modify: `src/renderer/stores/useAIStore.ts`、`src/renderer/components/AIPanel/ModelPicker.tsx`、`ModelPicker.css`、`UnifiedChatView.tsx`、`hooks/useChatEngine.ts`、`EmptyState.tsx`、`thinkingProtocol.ts`、`src/shared/types/ipc.ts`、`src/main/ipc/ai-handlers.ts`
- Create: `src/renderer/components/AIPanel/chatModelInfo.ts`
- Test: 修改 `src/test/unit/stores/useAIStore-models.test.ts`、`useAIStore.test.ts`、`src/test/unit/components/ModelPicker.test.tsx`、`thinkingProtocol.test.ts`；新建 `src/test/unit/components/chatModelInfo.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `describeModels`、`describeModel`、`ModelDescriptor`；Task 7 的 `useProviderStore`、`loadSelection`、`saveSelection`、`reconcileSelection`。
- Produces:

```ts
// useAIStore.ts —— model 和 modelByMode 里存的都是模型键
modelNotice: string | null;
clearModelNotice(): void;
syncModelsWithProviders(providers: ProviderView[]): void;   // 调 reconcileSelection，写回状态和 localStorage
// 删除：applyConfiguredFamilies、文件末尾的 getStats 启动调用

// ModelPicker.tsx —— 只加一个可选属性和分组标题，其余不动（减少与界面改造分支的冲突）
interface ModelPickerProps { /* 原有属性不变 */ options?: ModelInfo[] }   // 传了就用它代替 MODELS
export interface ModelInfo { /* 原有字段不变 */ group?: string }           // 分组标题（供应商名）；相邻选项的 group 变化时渲染一行 .ai-model-group
export function toModelInfo(d: ModelDescriptor): ModelInfo;               // id = d.key，provider = d.providerName，group = d.providerName

// thinkingProtocol.ts
export function thinkingProtocolFor(family: ModelFamily | undefined): string; // 参数从模型 ID 改为系列

// chatModelInfo.ts
export function useModelDescriptors(): ModelDescriptor[];                  // 订阅 useProviderStore
export function chatRequestTarget(d: ModelDescriptor | undefined): { model: string; providerId: string } | null;
```

行为：
- `useAIStore`：初始 `modelByMode` 来自 `loadSelection(localStorage)`；`setModel` 之后 `saveSelection`。`useProviderStore` 每次 `refresh` 完成后调用 `syncModelsWithProviders`（在 `useProviderStore.ts` 里用 `subscribe` 接上，避免两个 store 互相导入）。`Conversation.model` 继续存创建时的模型键，仍然只写不读；`conversationPersistence.deserialize` 里的 `resolveModelId` 迁移改为：能解析成模型键就保留，否则存空串。
- `UnifiedChatView`：`options = useModelDescriptors().map(toModelInfo)`；Agent 模式的 `whitelist` 是支持工具的键；一个可用模型都没有时，下拉框位置显示按钮“添加供应商”，点击切到设置页。`modelNotice` 非空时在输入框上方显示一行提示，带关闭按钮（调用 `clearModelNotice`）。
- `useChatEngine`：开头 `const info = describeModel(providers, model)`；下面这些地方都改用 `info`：上下文长度（`info?.contextWindow ?? 200000`）、是否支持图片（`info?.capabilities.vision`）、是否带工具（`info?.capabilities.tools`）、身份说明里的模型名和厂商（`info.label`；厂商按系列写 “Anthropic” / “OpenAI”，不再出现 `claude` / `openai` 这样的内部键）、`thinkingProtocolFor(info?.family)`、回复末尾的模型后缀（`info.label · info.providerName`）。发请求时 `window.mindcode.ai.chatStream(info.modelId, messages, callbacks, { providerId: info.providerId })`（带工具的同理）。`info` 为空时不发请求，直接显示“还没有可用的模型，请到“设置 → 供应商”里添加”。
- `EmptyState`：显示 `info.label` 和 `info.providerName`。
- `ipc.ts` 的 `AIStatsResult` 删掉 `configured`，`ai-handlers.ts` 的 `ai-stats` 不再计算它。
- `MODELS`、`TOOL_CAPABLE_MODELS` 两个导出保留（没有被渲染的旧组件 `AgentView`、`ChatView`、`ChatComposer` 还在导入它们），但 `UnifiedChatView`、`useChatEngine`、`EmptyState` 不再使用。

- [ ] **Step 1: 写失败的测试**

```ts
// useAIStore-models.test.ts（原来“默认模型是目录里的默认聊天模型”“默认模型跟着已配置的 Key 走”“启动时按主进程报告的 Key 配置调整默认模型”三组用例被下面这些取代）
it("没有供应商时四种模式的模型键都是空串", () => {});
it("syncModelsWithProviders 之后得到默认模型键，并写进 localStorage", () => {});
it("setModel 之后重新创建 store，能读回选择", () => {});
it("选择被替换时 modelNotice 有内容，clearModelNotice 之后为 null", () => {});
it("没有 applyConfiguredFamilies", () => {});
// ModelPicker.test.tsx
it("传了 options 时按 group 渲染分组标题，同名模型在两个供应商下是两个选项", () => {});
it("选择后回调拿到的是模型键", () => {});
it("不传 options 时行为不变（原有用例保持通过）", () => {});
// thinkingProtocol.test.ts
it("Claude 系列为空串，GPT 系列和未知系列带协议", () => {});
// chatModelInfo.test.ts
it("chatRequestTarget 把描述符拆成发给主进程的 model 和 providerId", () => {});
it("描述符为空时返回 null", () => {});
```

- [ ] **Step 2: 运行，确认失败** — `npx vitest run src/test/unit/stores src/test/unit/components`
- [ ] **Step 3: 实现**
- [ ] **Step 4: `npm run lint`、`npm test`、`npm run build` 全部通过**
- [ ] **Step 5: 提交**

```bash
git add src/renderer/stores/useAIStore.ts src/renderer/stores/useProviderStore.ts src/renderer/components/AIPanel src/renderer/services/conversationPersistence.ts src/shared/types/ipc.ts src/main/ipc/ai-handlers.ts src/test/unit/stores src/test/unit/components src/test/unit/services
git commit -m "feat(providers): 模型下拉框按供应商分组，聊天请求带上所选的供应商"
```

---

### Task 9: 设置页里的供应商列表

**Files:**
- Create: `src/renderer/components/Settings/ProviderSettings.tsx`、`ProviderSettings.css`
- Modify: `src/renderer/components/SettingsView.tsx`
- Test: `src/test/unit/components/ProviderSettings.test.tsx`

**Interfaces:**
- Consumes: Task 7 的 `useProviderStore`；Task 1 的 `KIND_LABELS`、`baseUrlWarning`。
- Produces: `export const ProviderSettings: React.FC`；内部状态 `editing: ProviderView | "new" | null`，Task 10 的对话框挂在这里。

界面（设置页是 228px 起的窄侧栏，所以每个供应商占两行）：

```
供应商                                  [添加]
Anthropic 官方                          [开关]
官方 · Key …3f2a · 4 个模型        [编辑] [删除]
我的中转站                              [开关]
中转站 · OpenAI 格式 · 未设置 Key · 12 个模型  [编辑] [删除]
```

行为：
- 列表为空时显示“还没有供应商。添加一个供应商（官方 Key 或中转站）后，它的模型会出现在模型下拉框里。”和“添加”按钮。
- 开关调用 `save({ ...供应商, enabled: !enabled })`（不带 `apiKey`）。
- “删除”先用现有的 `AIPanel/ConfirmDialog` 确认（文案“删除供应商“<名称>”？它的 API Key 也会一起删除。”），确认后调用 `remove`。
- `source === "env"` 的供应商：显示“来自 .env”，开关、编辑、删除都置灰，鼠标提示“请直接修改 .env 文件”。
- 操作失败时在列表上方显示返回的中文原因。
- 样式写在 `ProviderSettings.css`，颜色只用设置页已经在用的变量：`--vscode-foreground`、`--vscode-descriptionForeground`、`--vscode-input-background`、`--vscode-input-border`、`--vscode-panel-border`、`--vscode-button-background`。不用 Emoji。
- `SettingsView.tsx`：在分类按钮下方、设置项列表上方渲染 `<ProviderSettings />`；搜索框有内容时不显示它。只加这一处。

- [ ] **Step 1: 写失败的测试**（`vi.mock` 掉 `useProviderStore`，用 Testing Library）

```ts
it("空列表显示引导文字和添加按钮", () => {});
it("每个供应商显示类型、Key 的最后 4 位、模型个数；没有 Key 时显示“未设置 Key”", () => {});
it("页面上任何地方都不出现完整的 Key", () => {});
it("点开关调用 save，载荷里没有 apiKey 字段", () => {});
it("删除要先确认；取消则不调用 remove", () => {});
it("来自 .env 的供应商不能编辑和删除", () => {});
it("保存失败时显示返回的原因", () => {});
```

- [ ] **Step 2: 运行，确认失败** — `npx vitest run src/test/unit/components/ProviderSettings.test.tsx`
- [ ] **Step 3: 实现**
- [ ] **Step 4: 运行，确认通过；`SettingsView.test.tsx` 原有用例保持通过**
- [ ] **Step 5: 提交**

```bash
git add src/renderer/components/Settings/ProviderSettings.tsx src/renderer/components/Settings/ProviderSettings.css src/renderer/components/SettingsView.tsx src/test/unit/components/ProviderSettings.test.tsx
git commit -m "feat(providers): 设置页里的供应商列表"
```

---

### Task 10: 添加 / 编辑供应商的对话框

**Files:**
- Create: `src/renderer/components/Settings/ProviderDialog.tsx`
- Modify: `src/renderer/components/Settings/ProviderSettings.tsx`、`ProviderSettings.css`
- Test: `src/test/unit/components/ProviderDialog.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `validateDraft`、`baseUrlWarning`、`OFFICIAL_BASE_URLS`、`KIND_LABELS`、`familyOfModelId`；Task 6 的 `window.mindcode.providers.fetchModels` / `test`；Task 7 的 `useProviderStore.save`。
- Produces:

```ts
interface ProviderDialogProps { initial: ProviderView | null; existing: ProviderView[]; onClose(): void }
export const ProviderDialog: React.FC<ProviderDialogProps>;
```

界面（用 `createPortal` 挂到 `document.body` 的居中对话框，宽 480px，窄窗口时占满宽度）：

```
添加供应商
类型   (•) Anthropic 官方  ( ) OpenAI 官方  ( ) 中转站
名称   [我的中转站            ]
地址   [https://              ]   Claude 格式的地址不用带 /v1
       （地址是明文 http 且不是本机时，这里用警示色显示 baseUrlWarning 的文字）
格式   (•) Anthropic 格式  ( ) OpenAI 格式        ← 只有中转站显示
Key    [                      ]   编辑时留空表示不修改（当前：…3f2a）
模型   [获取模型列表]  [手动添加：________ +]
       [x] claude-sonnet-5-5   [x] claude-opus-5-5   [ ] claude-haiku-5-5 …
[测试连接]  结果文字                         [取消] [保存]
```

行为：
- 选类型时：官方两种把地址填成 `OFFICIAL_BASE_URLS` 对应的值、名称填成 `KIND_LABELS` 对应的值（用户没改过名称时）、模型列表填成目录里该系列的全部型号并全部勾选；中转站清空地址，模型列表为空。
- Key 输入框 `type="password"`、`autoComplete="off"`；组件状态里的 Key 只在这个对话框里存在，关闭即丢弃；编辑时初始为空，占位文字显示“留空表示不修改（当前：…<最后 4 位>）”。
- “获取模型列表”和“测试连接”把表单当前内容作为 `ProviderDraft` 传给主进程（见 Task 6）。进行中按钮禁用并显示“请求中…”。获取成功后把返回的模型并入列表（已有的保持原来的勾选状态，新出现的默认不勾选）；返回 `total > models.length` 时提示“已隐藏 N 个不是 Claude / GPT 的模型”；列表为空时提示“没有找到 Claude 或 GPT 开头的模型，可以手动添加”。失败时显示返回的 `error`。
- “手动添加”：输入的 ID 用 `familyOfModelId` 判断不出系列时提示“只支持 Claude 和 GPT 的模型（ID 以 claude- 或 gpt- 开头）”，不加入。
- “保存”：先在本地跑 `validateDraft`，有错就列在按钮上方、不发请求；通过后调用 `useProviderStore.save`，主进程返回的 `errors` 同样列出；成功后关闭。
- Esc 和点遮罩关闭；有未保存的修改时先确认。

- [ ] **Step 1: 写失败的测试**

```ts
it("选“Anthropic 官方”：地址、名称、模型列表按默认填好", () => {});
it("选“中转站”才出现格式选项", () => {});
it("地址是局域网的 http：显示明文提醒，但仍然可以保存", () => {});
it("编辑时 Key 输入框是空的；直接保存，载荷里 apiKey 是 undefined（Review Focus 6）", () => {});
it("填了新 Key 再保存，载荷里是新 Key", () => {});
it("Key 输入框是 password 类型", () => {});
it("获取模型列表：新模型并入且默认不勾选，已有的保持勾选", () => {});
it("获取失败：显示主进程返回的原因", () => {});
it("手动添加不是 Claude / GPT 的模型：提示并拒绝", () => {});
it("本地校验不过：列出原因，不调用 save", () => {});
it("主进程返回 errors：列出，不关闭对话框", () => {});
it("测试连接进行中按钮禁用", () => {});
```

- [ ] **Step 2: 运行，确认失败** — `npx vitest run src/test/unit/components/ProviderDialog.test.tsx`
- [ ] **Step 3: 实现**
- [ ] **Step 4: `npm run lint`、`npm test`、`npm run build` 全部通过**
- [ ] **Step 5: 提交**

```bash
git add src/renderer/components/Settings src/test/unit/components/ProviderDialog.test.tsx
git commit -m "feat(providers): 添加 / 编辑供应商的对话框"
```

---

### Task 11: 收尾清理与说明

**Files:**
- Modify: `.env.example`、`src/core/ai/config.ts`（只留导入用到的部分）、`src/test/unit/shared/no-stray-model-ids.test.ts`（如需把新文件加入扫描范围）
- Test: 现有全量测试

- [ ] **Step 1:** `.env.example` 顶部加一段说明：“从这个版本起，供应商在应用的“设置 → 供应商”里管理。这里的变量只在第一次启动、还没有任何供应商时被导入一次；之后修改这里不会生效。”
- [ ] **Step 2:** `config.ts` 删除不再被使用的导出（`isProviderConfigured`、`getConfiguredProviders`、`getProviderSafeInfo`，删除前用 `grep -rn` 确认没有引用）。
- [ ] **Step 3:** `grep -rn "defaultAIConfig" src --include='*.ts' --include='*.tsx'`，确认只剩 `index.ts`（导入）和 `core/indexing/embeddings/index.ts`（向量索引，保持关闭，本期不动）。
- [ ] **Step 4:** `npm run lint`、`npm test`、`npm run build` 全部通过。
- [ ] **Step 5: 提交**

```bash
git add .env.example src/core/ai/config.ts
git commit -m "chore(providers): 说明 .env 只在首次启动导入，清理不再使用的配置导出"
```

---

### Task 12: 真实 Electron 冒烟

**Files:**
- Create（不入库，沿用审计目录的惯例）: `docs/audits/evidence-2026-12-15/lab/s50.js`、`go-clean.sh`

用现有的无窗口实验脚本（`docs/audits/evidence-2026-12-15/lab/harness.js`，模拟接口走内存管道、不联网）。`go-clean.sh` 与 `go.sh` 相同，但四个 `MINDCODE_*` 变量都设为空串（模拟一台没有 `.env` 的新机器）。

- [ ] **Step 1:** `npm run build` 后运行 `s50.js`，逐项记录：
  1. 新机器启动：模型下拉框位置显示“添加供应商”；发消息得到“还没有可用的模型…”，模拟接口收到 0 个请求。
  2. 在设置页添加中转站：类型选“中转站”、Anthropic 格式，地址先填 `ftp://mock.ai.local`——保存被拒绝并提示地址必须以 http:// 或 https:// 开头。
  3. 把地址改成 `http://mock.ai.local/v1/`，Key 填 `sk-smoke-PLAINTEXT-9876`：对话框显示“明文发送”的提醒，保存成功；列表里显示的地址是规范化后的 `http://mock.ai.local`。
  4. “获取模型列表”：模拟接口收到 `GET /v1/models`，头里有 `x-api-key`；返回的 3 个模型里 2 个是 Claude、1 个是别的，界面提示隐藏了 1 个。
  5. 保存后模型下拉框出现分组“我的中转站”，选一个模型发消息：模拟接口收到 `POST /v1/messages`（不是 `/v1/v1/messages`），`x-api-key` 是刚才的 Key，界面显示回复。
  6. 在用户数据目录里全文搜索 `PLAINTEXT`：0 处命中；`providers.json` 里没有 `apiKey` 字段。
  7. 页面里执行 `JSON.stringify(await window.mindcode.providers.list())`：不含 `PLAINTEXT`。
  8. 重启应用（同一个用户数据目录）：供应商还在，下拉框选中的仍是上次的模型，发消息仍然成功。
  9. 停用这个供应商：下拉框回到“添加供应商”，输入框上方出现一次提示。
  10. 另起一个带 `MINDCODE_CLAUDE_API_KEY=mock-key-claude`、全新用户数据目录的场景：启动后列表里有“中转站（从 .env 导入）”或“Anthropic 官方”（按地址），直接能聊天；删除它再重启，不会再被导入。
- [ ] **Step 2:** 重跑第一期的 `s30`、`s40`、`s41`、`s42`，确认仍符合预期（`s40` / `s41` 的报错前缀会从“Anthropic 官方”变成导入后的供应商名，其余不变；`s42` 的预期按新的默认模型规则更新）。
- [ ] **Step 3:** 输出存到 `docs/audits/evidence-2026-12-15/out/s50-phase2a.txt`。

本任务没有入库的文件，不提交。

---

## 做完之后

- 一次独立的整分支审查（范围：分支起点到顶端），重点看 Review Focus 六条、Key 是否可能经日志或报错泄漏、`providers:*` 接口是否都校验了发送者。
- 交给用户在系统终端里用真实 Key 试：加一个官方 Key、加一个中转站，各发一条聊天和一条 Agent 消息。

## 本计划里我替用户做的决定（请审阅时留意）

1. 模型选择用不透明的“模型键”字符串（`供应商id::模型ID`）表示，而不是到处传一对字段——这样 `ModelPicker` 和对话记录几乎不用改。
2. 接口地址是明文 `http://` 且不是本机地址时，只在对话框里提醒“Key 会以明文发送”，不阻止保存（自建在局域网里的中转站常常只有 http）。
3. 提交信息、行内编辑这类只指定模型 ID 的内部调用，由主进程挑第一个有该模型的启用供应商；都没有时用默认模型所在的供应商。
4. 当前选中的模型按模式保存，重启后保留（现在每次启动都回到默认）。
5. 删除启动时对官方地址的预热请求。
6. Claude 的调用层继续用手写的 https 客户端，不改用官方 SDK（已装的 0.52 版早于 5.x，而 `package.json` 不能动）。
7. 钥匙串不可用时，`.env` 里的 Key 本次运行仍可用（只读），而不是让应用不能用。
8. 没有被渲染的旧组件（`AgentView`、`ChatView`、`ChatComposer` 等）不删，`MODELS` 导出为它们保留。
9. 向量索引保持关闭，不接入供应商。
10. 目录外的模型不提供“逐个关掉工具 / 图片能力”的开关（规格 5.1 提过），等有实际需要再加。
