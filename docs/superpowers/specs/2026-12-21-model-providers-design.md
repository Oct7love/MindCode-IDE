# 模型精简与供应商管理 设计文档

日期：2026-12-21　状态：待用户审阅

## 1. 目的与原因

用户同时使用 **中转站** 和 **官方 Key**；官方 Key 有三种来源：Anthropic / OpenAI 官网、Azure、AWS Bedrock。
现状的问题：

- 模型只能写在 `.env` 里（`MINDCODE_*_API_KEY` / `_BASE_URL`），改了要重启，没有界面；中转站、Azure、Bedrock 都接不上。
- 应用里有 Gemini / DeepSeek / GLM / Codesuc 四家用户不用的供应商，模型 ID 散落在约 40 个文件里，彼此不一致（聊天面板的下拉框里一个 GPT 都没有；Claude 还停在 Opus 4.6 / Sonnet 4.5）。

成功的样子：用户在设置里加一个供应商（选类型，填地址和 Key），它的模型就出现在模型下拉框里，可以聊天、用 Agent；下拉框里只有 Claude 和 GPT 的当前型号。

## 2. 目标 / 非目标 / 反目标

**目标**
- 只保留 Claude 和 GPT 两个模型系列，型号以官网为准。
- 在应用内增删改供应商：Anthropic 官方、OpenAI 官方、Azure（Claude 或 GPT）、AWS Bedrock（Claude）、中转站（OpenAI 格式或 Anthropic 格式）。
- 同一个模型可以来自多个供应商（如官方 Opus 5.5 和中转站 Opus 5.5），用户能分清并选择。

**非目标（本次不做）**
- Gemini、DeepSeek、GLM 等其他模型系列；Google Vertex。
- Bedrock 的 AWS Access Key / Secret 签名方式和 Azure 的 Entra ID 登录（只做 API Key）。Bedrock 上的 GPT 开源权重模型。
- 用量统计、计费、按供应商限流。
- 任何自动换模型重试（用户决定：不换模型，直接给出报错信息）。
- 行内补全（用户决定：先不做）。本次把行内补全功能关闭，不为它接入新的供应商；以后单独设计。

**反目标（做出来但出现这些就算失败）**
- API Key 以明文出现在磁盘、日志、渲染进程或任何 IPC 返回值里。
- 打开一个陌生项目，就能让它的文件影响供应商配置或读到 Key（审计 MC-003 的同类问题不得加重）。
- 用户什么都没点，应用就向付费接口发请求（启动探测、自动“测试连接”都不行）。
- 已经能用的 `.env` 配置升级后失效。

## 3. 约束

- Electron 30.5.1 主进程 / React 渲染进程；只用已安装的官方 SDK：`@anthropic-ai/sdk`（^0.52）和 `openai`（^4.70）。若 Bedrock 或 Azure 需要升级 SDK 或新增官方包，计划里写明版本并说明原因。
- 所有新 IPC 都走 `_typed.ts` 的类型化通道并做 `validateSender`；主进程向渲染进程推送只用 `sendToRenderer`（契约测试禁止直接 `webContents.send`）。
- lint 警告上限卡死在 555，不得新增警告。
- 新 Claude 模型的请求限制（来自 Anthropic 官方文档，2026-11）：Fable 5.2 / Opus 5.5 / Sonnet 5.5 **发送 `temperature`、`top_p`、`top_k` 会返回 400**，`budget_tokens` 和 `thinking: {type: "disabled"}` 也会 400，强制 `tool_choice`（`any` / `tool`）也会 400；可能返回 `stop_reason: "refusal"`。现有 `claude.ts` 只发 `max_tokens`，需保持；GPT 侧 `openai.ts` 目前发送 `temperature` 和 `max_tokens`，新 GPT 型号是否接受这两个参数必须在计划阶段按 OpenAI 官方文档核实。
- 测试不得调用真实付费接口；真实 Key 的冒烟测试由用户自己做。

## 4. 做法

**考虑过的三种做法**

| 做法 | 取舍 | 结论 |
|---|---|---|
| A. 统一“供应商”管理：每个供应商有类型、地址、Key 和模型列表，调用层只保留 Anthropic、OpenAI 两套协议 | 改动最大，但能覆盖中转站 + 三种官方来源，以后加供应商不用改代码 | **用户选定** |
| B. 在现有设置里加“地址 + Key”两个输入框，覆盖 `.env` | 改动最小；但 Azure 要部署名、Bedrock 要区域和不同的认证，接不上 | 不采用 |
| C. 一律走中转站的 OpenAI 格式 | 最省事；但官方 Claude Key 会失去原生能力（思考、提示缓存、工具调用格式） | 不采用 |

**分两期，用户决定一步步来：**
- **第一期：精简模型。** 删除 Gemini / DeepSeek / GLM / Codesuc 的代码和依赖，把模型清单合并成一份，只留 Claude 和 GPT 的当前型号；供应商仍从 `.env` 读取。第一期结束时应用照常可用。
- **第二期：供应商管理。** 供应商存储、Key 加密、按供应商路由、设置页和模型下拉框。

## 5. 设计

### 5.1 模型清单（唯一来源）

新建一份共享的模型目录（主进程和渲染进程都从这里读，删除其余各处的硬编码列表）。每个条目：

- `id`：发给接口的模型名
- `family`：`claude` | `gpt`
- `label`：界面显示名
- `capabilities`：`tools`、`vision`（替代现有的 `TOOL_CAPABLE_MODELS`、`VISION_CAPABLE_MODELS`）

内置的官方型号（计划阶段逐个按官网核对确切 ID，并在目录文件里注明核对日期和来源链接）：

- **Claude**（Anthropic 官方）：`claude-fable-5-2`、`claude-opus-5-5`、`claude-sonnet-5-5`、`claude-haiku-5-5`。
- **GPT**（OpenAI 官方，ID 已在官网各型号页核实）：`gpt-6.3-astra`（旗舰）、`gpt-6.2-sol`（均衡）、`gpt-6-luna`（低价大批量）。
- **Bedrock 上的 Claude**：使用推理配置文件 ID，如 `global.anthropic.claude-opus-5-5`、`global.anthropic.claude-haiku-5-5`；Sonnet 5.5 的配置文件 ID 搜索时未找到官方确认，计划阶段必须核实，核实不了就不内置。

**目录外的模型**（中转站常有带日期、`-thinking` 后缀或别名的 ID）（我的决定）：按 ID 前缀判断系列，`claude-` 开头的按 Claude 规则、`gpt-` 开头的按 GPT 规则；能力默认 `tools` 和 `vision` 都开启，用户可以在供应商的模型列表里逐个关掉。请求参数只看系列、不看协议：**任何 Claude 模型都不发 `temperature`、`top_p`、`top_k`**，即使走的是 OpenAI 格式的中转站。

**温度设置**（我的决定）：现有的温度设置（`renderer/constants`、`renderer/config/app.ts`、`intent-classifier.ts`）保留，但发给 Claude 时在请求层统一丢弃；设置界面不改。GPT 是否发送，按计划阶段核实的官方文档决定。

**旧 ID 迁移**：已保存的设置里若是被删掉或过时的 ID（如 `claude-sonnet-4-5-20250929`、`gpt-4o`、`deepseek-chat`），读取时换成默认模型，不报错。

**默认模型**（我的决定）：聊天和 Agent 默认 `claude-sonnet-5-5`；若没有可用的 Claude 供应商，就用第一个可用供应商里的第一个模型。

### 5.2 供应商（第二期）

| 类型 | 用户填写 | 协议 / 调用方式 | 模型来源 |
|---|---|---|---|
| Anthropic 官方 | Key（地址默认 `https://api.anthropic.com`，可改） | Anthropic SDK | 内置 Claude 列表 |
| OpenAI 官方 | Key（地址默认 `https://api.openai.com/v1`，可改） | OpenAI SDK，Chat Completions | 内置 GPT 列表 |
| Azure | 资源地址、Key、系列（Claude 或 GPT）、部署名（可多个） | Claude：`https://{resource}.services.ai.azure.com/anthropic`，Anthropic SDK，Key 放 `api-key` 头；GPT：`…/openai/v1`，OpenAI SDK，Key 放 `api-key` 头 | 用户填的部署名，每个部署指定对应的官方型号（用于能力判断） |
| AWS Bedrock | 区域、Bedrock API Key | 只支持 Claude。走官方文档给出的方式（`AWS_BEARER_TOKEN_BEDROCK` 同类的 Bearer 认证）；具体用 `bedrock-runtime` 还是 Claude in Amazon Bedrock 的 Messages 兼容端点，计划阶段按官方文档定 | 内置 Bedrock 配置文件 ID 列表 |
| 中转站 | 地址、Key、格式（OpenAI 或 Anthropic） | 按所选格式用对应 SDK | 点“获取模型列表”调用 `GET {地址}/models`，只保留 `claude-` / `gpt-` 开头的；也可手动增删 |

**数据结构**：每个供应商有 `id`（本地生成的 UUID）、名称、类型、地址、区域 / API 版本等类型专属字段、启用开关、模型列表。**Key 不在这个结构里。**

**模型的唯一标识**：`供应商 id + 模型 id`。已保存的选择（聊天、Agent 各自的模型）都存这两个值（我的决定）；若该供应商被删除或停用，就改用默认模型，并在界面上提示一次“原来选的供应商已不可用，已切换为 …”。第一期还没有供应商时，供应商 id 固定为 `anthropic-env` / `openai-env` 两个内置值。

**Azure 的模型 ID**（我的决定）：模型条目分成两个字段：`id` 是发给接口的名字，`baseModel` 是对应的官方型号，用来判断系列和能力。Azure 的 `id` 是部署名，它就是请求体里的 `model`（Foundry 上的 Claude 和 Azure OpenAI v1 都如此，计划阶段核实）；其他类型的 `id` 和 `baseModel` 相同。下拉框按供应商分组，显示为“Claude Opus 5.5 · 我的中转站”。所有原来靠前缀判断供应商的地方（`llm-client.ts`、`ai-handlers.ts` 的 `getProviderForModel`、`model-router.ts`、`base.ts` 的 `modelMapping`）都改为按这个标识路由。

**出错时不换模型**（用户决定）：删除 `llm-client.ts` 里全部回退链（`FALLBACK_MODELS`、`getFallbackModel`）和 `onFallback` 相关推送。请求失败就停下，把错误告诉用户，错误信息要说清：哪个供应商、哪个模型、什么原因（Key 无效 / 余额不足 / 限流 / 网络 / 服务端错误 / 模型拒答 `refusal`），不得包含 Key。是否保留对同一请求的自动重试（不换模型，例如限流后的有限次重试）由计划阶段按现有代码决定，并在计划里写明。

**行内补全关闭**（用户决定“先不做”）：第一期把补全开关默认改为关闭，并让 `ai:completion` / `ai:completion-stream` 在关闭时直接返回、不发请求；同时删除补全里“快模型和主模型同时请求”的竞速逻辑和硬编码的模型名。补全相关的设置项先隐藏。

### 5.3 Key 的保存与使用

- 供应商的非敏感配置存在用户数据目录（`app.getPath("userData")`）下的 JSON 文件里。
- Key 用 Electron `safeStorage` 加密（macOS 下由钥匙串保护），密文单独存放，按供应商 id 索引。`safeStorage` 不可用时拒绝保存并提示，**不退回明文**。
- Key 只在主进程里解密和使用。渲染进程只能拿到“是否已设置”和最后 4 位（如 `…3f2a`）；编辑时 Key 输入框留空表示不改。
- 日志里任何地方都不出现 Key（沿用现有 `***` 打码）。
- 供应商配置只来自用户数据目录，不读取当前打开项目里的任何文件。

### 5.4 与 `.env` 的兼容

已核实：项目里没有 `.env` 文件，只有 `.env.example`，所以删除 Codesuc 等变量不会让现有配置失效。现在 `.env` 从应用目录加载（`src/main/index.ts:14`，不是项目目录）。第二期首次启动时，如果供应商列表为空、而环境变量里有 `MINDCODE_CLAUDE_API_KEY` 或 `MINDCODE_OPENAI_API_KEY`，就各自导入成一个“Anthropic 官方 / OpenAI 官方”供应商（地址取对应的 `_BASE_URL`，没有就用官方地址），只导入一次。之后以应用内配置为准。

### 5.5 设置界面

设置里新增“供应商”页：

```
供应商                                          [+ 添加]
● Anthropic 官方      Key …3f2a     4 个模型     [编辑] [删除]
● 我的中转站          OpenAI 格式    12 个模型    [编辑] [删除]
○ Azure（已停用）     Claude         2 个部署     [编辑] [删除]

添加 / 编辑：
  类型  [Anthropic 官方 | OpenAI 官方 | Azure | AWS Bedrock | 中转站]
  名称  [________]
  地址  [________]      （Azure：资源地址；Bedrock：换成“区域”）
  Key   [________]      （编辑时留空表示不改）
  格式  [OpenAI | Anthropic]       （仅中转站）
  系列  [Claude | GPT] 部署名 [____] [+]   （仅 Azure）
  模型  [获取模型列表] [手动添加]   ☑ claude-opus-5-5  ☑ gpt-6.2-sol …
  [测试连接]                         [取消] [保存]
```

- **测试连接**只在用户点击时进行：能列模型的（Anthropic、OpenAI、中转站）调 `GET /models`，不计费；Azure 和 Bedrock 没有免费的列表接口，就发一个 `max_tokens` 为 1 的最小请求，按钮旁注明“会产生极少量费用”。
- 删除现有 `AISettings.tsx` 里那份过时的供应商 / 模型选择，以及 `SettingsPanel.tsx` 里 `ai.model` 的硬编码选项，改为读取模型目录。

### 5.6 删除的内容（第一期）

- `src/core/ai/providers/` 下的 `gemini.ts`、`deepseek.ts`、`glm.ts`、`codesuc.ts`，以及 `config.ts`、`llm-client.ts`、`ai-handlers.ts`、`model-router.ts`、`base.ts` 中与它们相关的配置、回退链、前缀路由、模型映射。
- `@google/generative-ai` 依赖：代码里已无引用，但**第一期不动 `package.json`**（用户在这个文件里有未提交的改动），留给用户之后自己运行 `npm uninstall @google/generative-ai`。
- 启动时对 Codesuc 的能力探测（审计记录过这个启动时自动外发的请求）。
- `.env.example` 中对应的变量说明。

### 5.7 其他受影响的地方

- 代码嵌入索引（`src/core/indexing/embeddings/index.ts`）现在借用 OpenAI 的 Key 和地址。第二期改为使用第一个启用的 OpenAI 官方或 OpenAI 格式的供应商；没有就保持关闭。（我的决定）
- `tokenizer.ts`、`tokenWorker.ts`、Agent / Composer / Review 等文件里硬编码的模型 ID，改为引用模型目录或默认模型。

## 6. 测试要求

- 模型目录：只含 Claude 和 GPT；旧 ID 迁移到默认模型。
- 路由：同一个模型 ID 在两个供应商下，会发到用户选的那个。
- 出错：请求失败时不调用任何其他模型，错误信息包含供应商和模型名、不含 Key。
- 行内补全关闭时，补全接口不发任何请求。
- Key：保存后磁盘上找不到明文；渲染进程 IPC 拿不到明文；`safeStorage` 不可用时保存失败。
- `.env` 导入：只发生一次，且只在供应商列表为空时。
- 中转站模型列表：解析 `/models` 返回、过滤非 Claude / GPT、接口出错时给出可读的错误。
- Claude 请求体：对新型号不包含 `temperature`、`top_p`、`top_k`、`budget_tokens`、强制 `tool_choice`。
- 全部用假的 HTTP / SDK，不发真实请求。真实 Key 冒烟（每种类型各一次聊天）由用户在系统终端里运行应用完成。

## 7. 留给实现者决定

- 模型目录、供应商存储、Key 存储的具体文件位置和命名。
- Bedrock 的具体调用方式（在官方文档给出的方式里选），以及是否需要新增官方包。
- GPT 新型号该用 `max_tokens` 还是 `max_completion_tokens`、是否接受 `temperature`（按 OpenAI 官方文档）。
- `refusal` 停止原因在界面上的提示文案。
- 设置页的具体样式，沿用现有设置页风格。

## 8. 计划阶段的核实结果（2026-12-21，均来自官方文档）

这一节的内容优先于前文中与它不一致的说法。

**8.1 型号**
- Claude：`claude-fable-5-2`、`claude-opus-5-5`、`claude-sonnet-5-5`、`claude-haiku-5-5`，四个都是 100 万上下文、12.8 万最大输出，都支持图片输入和工具调用。
- GPT：`gpt-6.3-astra`、`gpt-6.2-sol`、`gpt-6-luna`，都是 105 万上下文、12.8 万最大输出，都支持图片输入。

**8.2 GPT 的工具调用必须走 Responses API**
- OpenAI 的 function calling 指南写明：Astra 和 Sol 的工具调用需要 Responses API；Chat Completions 上只有把推理强度设为 `none` 才能调用工具，而 Sol 拒绝 `none`，Astra 的可选值里没有 `none`。Luna 在 Chat Completions 上设 `none` 可以。
- Chat Completions 上 `max_tokens` 已弃用、部分推理模型会拒绝，要用 `max_completion_tokens`；开启推理时自定义 `temperature` / `top_p` 可能被拒绝。
- **决定**：第一期 GPT 只做聊天（Chat Completions，发 `max_completion_tokens`，不发 `temperature` / `top_p`），GPT 的 `tools` 和 `vision` 能力先标为关闭，所以 Agent 模式里选不到 GPT。GPT 的工具调用（Responses API）和图片输入放到第二期，和“中转站是否支持 Responses API”一起设计。

**8.3 Claude 5.x 的思考内容**
- 这些型号默认开启思考（Fable 5.2、Opus 5.5 关不掉）。响应里会先出现 `thinking` 块，默认内容为空、只带签名。
- 官方建议在工具调用循环里把 `thinking` 块原样带回；但**把历史里的 `thinking` 块全部去掉是允许的**（迁移指南的“strip every thinking block”恢复路径），只是模型每一轮都要重新规划，Agent 任务的质量和费用会差一些。被接口拒绝（400）的是“改过、调换顺序或只去掉一部分”。
- 现有 `claude.ts` 从不回传 `thinking` 块，属于“全部去掉”，所以**在 5.x 上能正常工作**。
- **决定**：第一期保持这个行为；第二期把调用层改到官方 SDK 时，再实现 `thinking` 块原样回传。
- 思考消耗的 token 也算在 `max_tokens` 里，现有默认值 4096 太小，可能只思考、不出正文。**决定**：默认上限改为 32000。
- `stop_reason: "refusal"`（HTTP 200、正文为空）四个型号都可能返回，必须当作错误提示用户，不能显示成空回复。
- 请求头 `anthropic-version: 2023-06-01` 仍被接受（官方迁移指南把它列为可继续停留的版本），第一期不改。

**8.4 自动换模型的另一处：智能路由**
- 聊天引擎里有一个“智能路由”（`core/ai/model-router.ts`），会按任务类型把 Opus 换成 Haiku 等。它默认关闭，唯一的开关在没有被任何界面使用的 `AISettings.tsx` 里，用户打不开。
- **决定**：按“不换模型”的要求，连同它的状态字段一起删除。

**8.5 没人使用的旧文件**
以下文件没有被任何地方导入或渲染，而且里面是过时的模型 / 供应商列表，第一期直接删除：`AIPanel/AISettings.tsx`、`components/ChatPanel.tsx`（及其 CSS）、`components/SettingsPanel.tsx`、`components/Settings/SettingsPanel.tsx`（及其 CSS）、`components/Editor.tsx`（及其 CSS）、`hooks/useCompletion.ts`、`core/ai/completion-enhancer.ts`、`core/ai/router.ts`、`core/ai/model-router.ts`。其余只含一两个模型名的旧文件，只改那一行。

## 9. 资料来源（2026-12-21 检索）

- OpenAI 模型：https://developers.openai.com/api/docs/models ，发布记录：https://help.openai.com/en/articles/9624314-model-release-notes
- OpenAI 各型号页：https://developers.openai.com/api/docs/models/gpt-6.3-astra 、https://developers.openai.com/api/docs/models/gpt-6.2-sol 、https://developers.openai.com/api/docs/models/gpt-6-luna ；工具调用：https://developers.openai.com/api/docs/guides/function-calling ；Chat Completions 参数：https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
- Claude 型号与思考：https://platform.claude.com/docs/en/about-claude/models/overview 、https://platform.claude.com/docs/en/build-with-claude/thinking/adaptive 、https://platform.claude.com/docs/en/models/opus-5-5/migration-guide 、https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
- AWS Bedrock 上的 Claude：https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-5-5.html 、https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.html 、https://platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock
- Azure / Microsoft Foundry 上的 Claude：https://platform.claude.com/docs/en/build-with-claude/claude-in-microsoft-foundry 、https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-claude

## 10. 第二期的拆分与补充决定（2026-12-22，待用户审阅）

这一节在第一期完成后补写，优先于前文中与它不一致的说法。凡是标“我的决定”的，用户都可以推翻。

### 10.1 第二期拆成三份计划

| 计划 | 内容 | 做完后用户能做什么 |
|---|---|---|
| **A 供应商管理** | 供应商存储、Key 加密、按“供应商 + 模型”路由、`.env` 一次性导入、设置页（列表 + 添加 / 编辑对话框）、模型下拉框按供应商分组。类型：Anthropic 官方、OpenAI 官方、中转站（两种格式） | 在界面里加官方 Key 或中转站，选它的模型聊天；Claude 可以用 Agent |
| **B Azure 与 Bedrock** | 在 A 的基础上加两种类型：Azure（Claude 或 GPT，按部署名）、AWS Bedrock（Claude，Bedrock API Key） | 用 Azure / Bedrock 的 Key |
| **C Agent 能力** | GPT 走 Responses API 的工具调用和图片输入；Claude 在工具循环里原样回传思考块；界面上的“思考过程”改读官方的思考摘要 | GPT 也能用 Agent 和看图；Claude 的 Agent 更省、更稳 |

顺序 A → B → C（用户说过“agent 后面再做”）。每份计划单独审阅、单独合并。A 的计划：`docs/superpowers/plans/2026-12-22-provider-management-phase2a.md`。B、C 的计划等 A 获批后再写。

### 10.2 对前文的修改和补充（都是我的决定）

1. **Claude 的调用层不改用官方 SDK**（改 8.3 的说法）。已安装的 `@anthropic-ai/sdk` 是 0.52.0，类型早于 5.x（思考配置只有 enabled / disabled，没有 adaptive、display、`stop_details`），而 `package.json` 里有用户未提交的改动、不能升级依赖。手写的 https 客户端（`claude.ts`）已经适配并测试过 5.x，第二期把它的地址和认证头参数化即可。OpenAI 一侧继续用已安装的 `openai` 4.104.0，它已经带 Responses API。
2. **每次请求新建一个客户端实例**。现在两个供应商实例是全局单例，模型靠 `setModel` 写在实例上，两个并发请求会互相改模型。排队和熔断的键也从“模型 ID”改成“供应商 id + 模型 ID”。
3. **用“模型键”表示选择**（细化 5.2 的“供应商 id + 模型 id”）：渲染进程里是一个不透明的字符串 `供应商id::模型ID`；发给主进程时拆成 `providerId` 和 `model` 两个字段。
4. **只带模型 ID 的内部调用**（提交信息、行内编辑、Composer）不指定供应商，由主进程挑第一个有该模型的启用供应商，都没有时用默认模型所在的供应商。
5. **当前选中的模型按模式保存**，重启后保留（现在不保存，每次启动回到默认）。
6. **明文 `http://` 的地址只提醒、不阻止**（5.2 没有写）：自建在局域网里的中转站常常只有 http。非 `http` / `https` 的协议一律拒绝。
7. **`.env` 导入在钥匙串不可用时的行为**（补 5.4）：不导入、不写任何文件，本次运行里 `.env` 的两个供应商照常可用但只读。
8. **删除启动时的预热请求**：它总是去连 Anthropic / OpenAI 的官方地址，而用户可能只用中转站；这也符合“用户没点就不发请求”。
9. **向量索引保持关闭**（改 5.7 的说法）：它现在默认关闭、没有任何界面能打开，接入供应商没有意义，等以后真的要用再做。
10. **目录外模型的能力开关先不做**（改 5.1 的说法）：Claude 系列默认支持工具和图片，GPT 系列在计划 C 之前都不支持；等有实际需要再加逐个开关。
11. **没配 Key 的报错文案**随 A 改为指向“设置 → 供应商”，不再提 `.env` 变量名。
12. **已保存的 Key 只发到保存它时的地址**（补 5.3）：修改已有供应商的地址或格式时必须重新填写 Key，“测试连接”“获取模型列表”也一样。否则页面一旦被攻破，就能把地址改成自己的服务器来偷 Key。
13. **接口地址里不允许带 `?`、`#` 和 `用户名:密码@`**，请求不跟随跳转。
14. **`.env` 的导入条件**按 5.4 原文实现（“列表为空”），另记一个“已导入过”的标记，保证只导入一次：先启动过一次、后来才写 `.env` 的也能导入；导入后删掉的不会再回来。
15. **流式请求出错后只通知页面一次**（现在同一个错误会发两次，是审查时记下的既有问题，改路由时顺手消除）。

计划 A 的初稿还交给一个没有上下文的只读代理对照真实代码核对过一遍，它提出的 20 条意见（其中 2 条必须改）都已经改进计划里。

### 10.3 和界面改造的关系

另一个会话正在分支 `feat/ui-obsidian`（独立工作目录）上做界面改造，它的设计文档约定：只给设置面板换肤、不改布局；模型下拉框换图标、数据仍来自模型目录；合并顺序是先 `feat/model-providers`、后界面分支。

计划 A 会改到的共同文件：`ModelPicker.tsx`、`UnifiedChatView.tsx`、`hooks/useChatEngine.ts`、`SettingsView.tsx`、`stores/useAIStore.ts`。为了少冲突：
- 新界面全部放进新文件（`Settings/ProviderSettings.tsx`、`Settings/ProviderDialog.tsx`、`AIPanel/chatModelInfo.ts`、`stores/useProviderStore.ts`、`stores/modelSelection.ts`）。
- `ModelPicker.tsx` 只加一个可选属性和一行分组标题；`SettingsView.tsx` 只加一处渲染。
- 新界面的颜色只用设置页现在就在用的 `--vscode-*` 变量，不用 Emoji，之后由界面分支统一换肤。

谁先合并需要用户决定：计划 A 可以等界面改造合并后再开工（冲突最少，但要等），也可以并行做、后合并的一方变基。

### 10.4 计划 B、C 用到的官方事实（2026-12-22 核实，均读自官方文档）

**AWS Bedrock（用 Bedrock API Key）**
- **bedrock-mantle 路线**（推荐）：`POST https://bedrock-mantle.{区域}.api.aws/anthropic/v1/messages`，Key 放 `x-api-key` 或 `Authorization: Bearer`，带 `anthropic-version` 头，请求体就是标准的 Messages 请求体（`model` 在请求体里），流是普通的 SSE。模型 ID 不带前缀：`anthropic.claude-opus-5-5`、`anthropic.claude-sonnet-5-5`、`anthropic.claude-haiku-5-5`。**这条路线上没有 Fable 5.2。**
- **bedrock-runtime 路线**：`POST https://bedrock-runtime.{区域}.amazonaws.com/model/{模型ID}/invoke-with-response-stream`，`Authorization: Bearer`；请求体不带 `model` 和 `stream`，必须带 `"anthropic_version": "bedrock-2023-05-31"`；响应是 AWS 的二进制事件流（每帧里是 base64 的事件 JSON），不是 SSE。模型 ID 要带前缀，如 `global.anthropic.claude-sonnet-5-5`、`global.anthropic.claude-fable-5-2`（另有 `us.` 等地域前缀）。Fable 5.2 在 Bedrock 上只有这条路线。
- 免费验证 Key：`GET https://bedrock-mantle.{区域}.api.aws/v1/models`（`Authorization: Bearer`，返回 OpenAI 形状的列表）。短期 Key 只能在生成它的区域使用。
- 拒答（`stop_reason: "refusal"`、`stop_details`）和思考块的行为与 Anthropic 官方接口一致。
- **我的决定（计划 B）**：先只做 bedrock-mantle 路线——现有的 `claude.ts` 换个地址就能用，不需要 AWS 的包；Bedrock 上暂不提供 Fable 5.2。要支持它得手写二进制事件流的解码，等用户确实需要再做。

**Azure**
- **Foundry 上的 Claude**：地址 `https://{资源名}.services.ai.azure.com/anthropic`，接口 `/v1/messages`；Key 放 `api-key` 或 `x-api-key`；`Authorization: Bearer` 是给 Entra ID 令牌用的，**不能把 Key 也放进去**（现有 `claude.ts` 两个头都发，计划 B 要按供应商类型区分）；带 `anthropic-version`；请求体的 `model` 是部署名；流是标准 SSE。Foundry 上没有模型列表接口，所以“测试连接”只能发一个最小的计费请求。Fable 5.2 不在 Foundry 上。
- **Azure OpenAI v1**：地址 `https://{资源名}.openai.azure.com/openai/v1/`（`services.ai.azure.com` 的形式也接受）；Key 放 `api-key` 头或 `authorization` 头（OpenAI SDK 默认的方式可用）；`api-version` 不再必需；`model` 是部署名；支持 Responses API；`GET {地址}/models` 可以用来免费验证 Key。

**模型列表（计划 A 的 Task 5）**
- Anthropic：`GET /v1/models?limit=1000`（`limit` 最大 1000），头 `x-api-key` 和 `anthropic-version`；返回 `{ data: [{ id, display_name, … }], has_more, first_id, last_id }`。
- OpenAI：`GET /v1/models`，返回 `{ object: "list", data: [{ id, object, created, owned_by }] }`，没有显示名、没有分页。

**OpenAI Responses API（计划 C）**
- `POST /v1/responses`，字段 `model`、`input`、`instructions`、`tools`、`stream`、`max_output_tokens`（含推理 token）、`reasoning`、`store`、`include`。函数工具是扁平结构：`{ type: "function", name, description, parameters, strict }`；不写 `strict` 时接口会尝试把 schema 规范成严格模式，要关掉就显式写 `strict: false`。
- GPT-6.2 及以后，顶层的 `instructions` 被排在 `input` **之后**；为了缓存，稳定的系统提示词应该作为 `input` 的第一条 `developer` 消息。
- 流事件：文字 `response.output_text.delta`；函数调用 `response.output_item.added`（带 `call_id`、`name`）→ `response.function_call_arguments.delta` / `.done` → `response.output_item.done`；结束 `response.completed` / `response.incomplete`（`incomplete_details.reason` 有 `max_output_tokens`、`content_filter` 等）/ `response.failed`；拒答 `response.refusal.delta` / `.done`；流中出错是 `{ type: "error", code, message }`。
- 不用服务端状态（`store: false`）时：下一轮把上一轮的**全部输出项原样、按顺序**带回，再追加 `{ type: "function_call_output", call_id, output }`。推理项必须和工具结果一起带回；`store: false` 时推理项默认就带 `encrypted_content`，不需要再写 `include`。流式时要从 `response.output_item.done` 里取完整的项。
- 图片输入：`{ type: "input_image", image_url: "data:image/png;base64,…" }`，和 `input_text` 一起放在用户消息的 `content` 数组里。
- 推理强度不是 `none` 时不能发 `temperature`、`top_p`；长度上限参数是 `max_output_tokens`。`gpt-6.3-astra` 和 `gpt-6.2-sol` 不接受 `none`。
- OpenAI 的文档没有提第三方中转站是否实现了 `/v1/responses`——这一点**没法从官方核实**，计划 C 要让 OpenAI 格式的中转站在不支持时给出明确的报错，而不是假设支持。

**Claude 的思考内容（计划 C；同时确认第一期的做法没有问题）**
- 拒答的类别在流里位于 `message_delta.delta.stop_details`（官方文档给了事件原文）。第一期的修复就是这么读的。
- 工具循环里回传思考块的规则（官方“Thinking with tool use”页的表）：原样回传 → 模型接着之前的推理继续；改动、调换顺序或只去掉一部分 → 400；**全部去掉 → 不报错，只是模型丢掉那段推理**；保留 `thinking` 却去掉 `redacted_thinking` → 可能 400。第一期的 `claude.ts` 属于“全部去掉”，所以能用，只是 Agent 任务会慢一些、贵一些。这一条仍然建议用户用真实 Key 跑一次 Agent 确认。
- 回传时：把响应的 `content` 作为一条助手消息原样追加（思考块在最前）。在 5.x 上，思考块还和它之前的系统提示词、工具列表、全部消息绑定：这些内容只要改过，Fable 5.2 一定返回 400，Opus / Sonnet / Haiku 5.5 可能返回 400。所以计划 C 要先把聊天引擎改成“只追加、不改历史”（现在系统提示词里带着“当前文件”，会话中途会变；还有历史压缩），再开回传。
- 界面要显示思考摘要：请求里写 `thinking: { type: "adaptive", display: "summarized" }`，摘要文字在 `thinking_delta` 里；四个 5.x 型号都接受，Bedrock 和 Foundry 上也可用。

**对前文的更正**
- 强制 `tool_choice` 和关闭思考会被拒绝，只对 Fable 5.2、Opus 5.5、Sonnet 5.5 成立；Haiku 5.5 接受强制 `tool_choice`。应用里两样都不用，不受影响。
- 采样参数：Sonnet 5.5 和 Haiku 5.5 只拒绝非默认值；一律不发仍然是对的。

### 10.5 资料来源（2026-12-22 检索）

- Bedrock：https://platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock 、https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys-use.html 、https://docs.aws.amazon.com/bedrock/latest/userguide/inference-messages-api.html 、https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-sonnet-5-5.html 、https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-fable-5-2.html 、https://docs.aws.amazon.com/bedrock/latest/userguide/models-get-info.html
- Azure：https://platform.claude.com/docs/en/build-with-claude/claude-in-microsoft-foundry 、https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-claude 、https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle
- OpenAI Responses：https://developers.openai.com/api/reference/resources/responses/methods/create 、https://developers.openai.com/api/reference/resources/responses/streaming-events 、https://developers.openai.com/api/docs/guides/function-calling 、https://developers.openai.com/api/docs/guides/reasoning 、https://developers.openai.com/api/docs/guides/images-vision 、https://developers.openai.com/api/docs/guides/migrate-to-responses
- 模型列表：https://platform.claude.com/docs/en/api/models/list 、https://developers.openai.com/api/reference/resources/models/methods/list
- Claude 思考与拒答：https://platform.claude.com/docs/en/build-with-claude/thinking/reference/tool-use 、https://platform.claude.com/docs/en/build-with-claude/thinking/reference/blocks 、https://platform.claude.com/docs/en/build-with-claude/thinking/reference/configuration 、https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks 、https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/handle-streaming-refusals
