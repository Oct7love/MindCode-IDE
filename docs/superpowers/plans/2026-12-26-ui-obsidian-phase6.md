# 第六阶段：按外部设计评审修改 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 落实外部设计评审里核实成立的建议，以及用真实内容走查时自己发现的问题。

**Architecture:** 先做三处公共基础（主题推导、差异组件、对话引擎的步骤记录），再改用到它们的界面。能抽成纯函数的判断（差异折叠、步骤汇总、搜索结果裁切、文件类型）放进单独的小文件测试，组件只负责呈现。

**Tech Stack:** Electron 30（Chromium 124）、React 18、TypeScript、Vite、Monaco 0.52.2、Zustand、Vitest。

**Spec:** docs/superpowers/specs/2026-12-26-ui-obsidian-review-round.md（与 2026-12-22 的规格、设计冲突时，以后两者为准）

## Global Constraints

- 不新增依赖，不改 `package.json`；不新增 `!important`（棘轮 4）和字形图标（棘轮 0）；lint 警告不超过 457。
- 组件样式不写颜色字面量，只用 `--mc-*`；字号只用 11 / 12 / 12.75 / 13 / 14 / 20；圆角只用 4 / 6 / 8 / 10。
- 界面文案中文；快捷键文字走 `formatShortcut`，只写真的能触发的键。
- 测试不发真实请求、不监听端口。只在本机提交，信息用中文 `类型(范围): 说明`。
- 每个任务：先写失败测试并看着它失败，再实现；完成时跑相关测试与 `tsc`，最后一个任务跑全量。

## Review Focus

- 等待确认时用户按停止、切换对话或继续打字：不能写盘，不能误触按钮（任务 4）。
- 同一轮里有两个写文件调用：第二个还没轮到确认，界面上不能有任何绕过确认的写入口（任务 4）。
- CRLF 文件、空文件、上万行文件、内容完全相同：差异不能整块变红绿、不能卡死、不能空白（任务 2）。
- 旧对话（没有 `note`、`isError`，`toolCalls` 只有最后一轮）照常显示（任务 3）。
- 供应商对不同轮次返回相同的工具调用 id：状态不能串到别的步骤（任务 3）。

---

### Task 1: 主题推导与公共控件

**Files:** Modify `src/renderer/utils/themes.ts`、`styles/controls.css`、`styles/markdown.css`、`components/{WelcomePage.css,SettingsView.tsx,SettingsView.css}`、`components/LSP/DiagnosticsPanel.{tsx,css}`、`components/AIPanel/ContextPicker.css`、`components/StatusBar/StatusBar.css`；Test `src/test/unit/utils/` 下现有的主题测试

**Interfaces — Produces:**
- `legible(color: string, backgrounds: string[], min = 4.5): string`（themes.ts 导出）：不是 `#rrggbb` 原样返回；不足 `min` 时每步 4% 混向黑（底色亮）或白（底色暗），直到对所有底色都达标。
- CSS：`.mc-filter`（配 `aria-pressed`）、`.mc-button--danger`

- [ ] 测试：全部主题的 primary / secondary / muted 在 app、sidebar、editor、input、composer、elevated、overlay 上 ≥ 4.5；`legible("#858d9f", ["#0b0c0e"])` 原样返回；`type === "light"` 的主题里 composer / input / elevated / overlay 等于 editor 与 app 中更亮的那个；`hc` 不变。
- [ ] 实现。`.mc-button:hover` 改为在 `--mc-bg-elevated` 上叠 `--mc-bg-hover`；`.inline-code` 用 `--mc-bg-pressed`；浅色主题下 `.welcome-action:hover` 用 `--mc-bg-hover`。
- [ ] 设置与问题面板的筛选按钮换成 `.mc-filter`，删掉各自的旧规则；引用选择器选中行的关键字用 `--mc-text-secondary`；去掉状态栏两处 `opacity: 0.8`。
- [ ] 提交 `feat(themes): …`

### Task 2: 差异

**Files:** Create `src/renderer/utils/lineDiff.ts`、`src/renderer/components/diff/DiffView.tsx`、`DiffView.css`；Modify `components/AIPanel/DiffBlock.{tsx,css}`；Test `src/test/unit/utils/lineDiff.test.ts`、`components/DiffView.test.tsx`、`DiffBlock.test.tsx`

**Interfaces — Produces:**
```ts
export interface DiffLine { type: "unchanged" | "added" | "removed"; text: string; oldLine?: number; newLine?: number }
export interface DiffFold { type: "fold"; lines: DiffLine[] }
export function diffLines(before: string, after: string): DiffLine[]      // 忽略 \r；去掉首尾相同部分后用 Myers，差异超过 2000 处时退回“全删全增”
export function foldUnchanged(lines: DiffLine[], context = 3, minHidden = 4): (DiffLine | DiffFold)[]
export const DiffView: React.FC<{ before: string; after: string; view?: "unified" | "split"; maxHeight?: number }>
```

- [ ] 测试 `diffLines`：改一行得到一删一增；行号正确；CRLF 与 LF 内容相同则没有增删；空 → 三行为三增；`"}"` 重复多次的文件只标出真正新增的行；2 万行只改一行 < 200ms；完全不同的 5000 行不超过 1s。
- [ ] 测试 `foldUnchanged`：第 20 行改动 → 首个元素是 `fold`（16 行），前后各 3 行；两处改动相隔 9 行不折叠、相隔 10 行折叠 4 行；没有改动 → 只有一个 `fold`。
- [ ] 测试 `DiffView`：折叠行文字 `已隐藏 16 行未改动代码`，点击后这些行出现；没有改动时显示 `没有差异`；分栏时左右行数相同（缺的一侧补空行）。
- [ ] 实现；滚动条用 `::-webkit-scrollbar`（先把 `scrollbar-width`、`scrollbar-color` 设回 `auto`）使其常显。
- [ ] `DiffBlock` 改用 `DiffView`：`maxHeight` 默认 260，路径只显示目录，标题栏 32、状态行 28。
- [ ] 提交 `feat(diff): …`

### Task 3: 引擎保留每一轮，步骤可收起

**Files:** Modify `components/AIPanel/hooks/useChatEngine.ts`、`stores/useAIStore.ts`（`ToolCallStatus.note?: string`）、`AssistantMessage.{tsx,css}`、`UserMessageBlock.tsx`、`UnifiedChatView.{tsx,css}`、`aiIcons.ts`；Create `components/AIPanel/ToolTrail.tsx`、`toolSteps.ts`、`replyText.ts`；Test 现有引擎测试、`toolSteps.test.ts`、`replyText.test.ts`、`ToolTrail.test.tsx`、`AssistantMessage.test.tsx`

**Interfaces — Produces:**
```ts
// toolSteps.ts
export type Segment = { kind: "steps"; calls: ToolCallStatus[] } | { kind: "write"; call: ToolCallStatus }
export function toSegments(calls: ToolCallStatus[]): Segment[]
export function summarizeSteps(calls: ToolCallStatus[]): { text: string; failed: number }
// replyText.ts
export function splitThinking(raw: string): { text: string; thinking: string }   // 未闭合的 <thinking> 也算思考
export function parseProviderError(text: string): { reason: string; source?: string } // 【供应商 · 模型】原因 → source 用模型显示名
export function sameRefs(a?: ContextItem[], b?: ContextItem[]): boolean
```

- [ ] 引擎测试：两轮工具调用后消息里有两轮的 `toolCalls`，每轮正文成为该轮第一个调用的 `note`，`content` 是最后一轮正文；两轮思考以空行相连；两轮返回同一个 id 时各自更新自己的状态；思考中按停止后 `thinkingContent` 仍在、`content` 为 `[已停止]`；执行中按停止后未开始的调用变成 `failed / 已停止`。
- [ ] 纯函数测试：3 个相邻读取 + 1 个写入 + 1 个搜索 → `steps(3)、write、steps(1)`；汇总 `已执行 5 步 · 读取 tasks.ts、搜索 listTasks 等`，两步以内不加“等”；报错解析把 `claude-sonnet-5-5` 显示为 `Claude Sonnet 5.5`，没有【】时整段作为原因。
- [ ] 组件测试：2 步平铺；3 步完成后只有一行 `aria-expanded="false"` 的汇总，点开显示全部；生成中显示汇总和最新一步；有失败时汇总含 `1 步失败`；引用与上一条相同的用户消息不显示标签。
- [ ] 实现，并按 3.1 的间距改样式。
- [ ] 提交 `feat(ai): …`

### Task 4: 对话流里的确认

**Files:** Create `components/AIPanel/ToolConfirmCard.{tsx,css}`；Delete `ConfirmDialog.tsx`（AIPanel 目录下的）；Modify `UnifiedChatView.{tsx,css}`、`ToolTrail.tsx`、`WriteFileToolBlock.tsx`、`useChatEngine.ts`；Test `ConfirmDialog.test.tsx` 改写为 `ToolConfirmCard.test.tsx`、`WriteFileToolBlock.test.tsx`、`AIPanel.test.tsx`

**Interfaces — Consumes:** `DiffView`、`diffLines`、`ToolTrail`；**Produces:** `interface ToolConfirm { callId: string; onAllow(): void; onReject(): void }`

- [ ] 测试：写已有文件的卡片标题 `请求写入文件`，有 `+1`、`−1`、差异，没有 `{`、`\n` 原文；新文件标题 `请求创建文件`、`新文件 · 3 行`；命令卡片有工作目录、`$` 和命令，按钮 `运行命令`。
- [ ] 测试：Esc（焦点在面板内或 body）→ 拒绝且不触发停止；焦点在编辑器时 Esc 不处理；出现时不移动焦点；等待确认时按停止 → 不写盘，状态 `已停止`；`pending` 但没轮到的写入没有任何按钮。
- [ ] 测试：确认前读的是磁盘上的当前内容，写完之后差异仍以那份内容为准。
- [ ] 实现：确认卡与写完后的差异块是同一个 `WriteFileToolBlock` 实例，避免写盘后再读“原内容”。去掉 `DiffBlock` 的应用 / 拒绝 / 在编辑器中打开。
- [ ] 提交 `feat(ai): …`

### Task 5: AI 面板其余部分

**Files:** Modify `AIPanel.{tsx,css}`、`ConversationList.{tsx,css}`、`PendingChanges.{tsx,css}`、`ModelPicker.{tsx,css}`、`EmptyState.tsx`、`MarkdownRenderer.tsx`、`styles/markdown.css`、`McIcons.tsx`；Test 对应的现有测试

- [ ] 测试：打开历史后面板里只有一个“新建”和一个“关闭”，有“返回对话”按钮；历史预览里没有【】。
- [ ] 测试：模型列表按厂商分组（组间 `role="separator"`），行内没有 `svg[data-family]`；没有打开文件夹时 Ask 的提问是 `想聊点什么？`，建议里没有“当前文件”“这个项目”。
- [ ] 测试：“应用”按钮的图标不是对勾；代码块、表格、差异的滚动条常显；表格内 `.inline-code` 不折行。
- [ ] 实现并提交 `feat(ai): …`

### Task 6: 命令面板、右键菜单、对话框

**Files:** Modify `CommandPalette.{tsx,css}`、`FileContextMenu.tsx`、`styles/components.css`（删旧规则）、`hooks/useFileOperations.ts`；Create `components/Dialogs.{tsx,css}`、`components/FileContextMenu.css`；Test `CommandPalette.test.tsx`、新建 `FileContextMenu.test.tsx`、`Dialogs.test.tsx`

- [ ] 测试：命令行最后一个子元素是键帽且名称占满剩余宽度；右键菜单里没有 `Ctrl+C`、`F2`（文件树上没有绑定这些键）；菜单项是 `role="menuitem"`，可用方向键与回车操作，禁用项点了没反应；对话框输入框 `spellcheck="false"`；删除按钮是 `.mc-button--danger`；Esc 取消、Tab 不离开对话框、输入法选字时回车不提交。
- [ ] 实现并提交 `feat(ui): …`

### Task 7: 行内 AI 编辑

**Files:** Modify `InlineEditWidget.tsx`、`CodeEditor.tsx`、`styles/components.css`（删旧规则）；Create `components/InlineEditWidget.css`；Test 新建 `InlineEditWidget.test.tsx`

- [ ] 测试：没有标题栏；键位提示走 `formatShortcut`；生成后显示 `DiffView` 和 `接受` / `拒绝`；出错时显示原因和 `重试`（重新发送，而不是只清掉错误）；关闭或卸载时取消正在进行的请求；输入法选字时回车不发送。
- [ ] 实现并提交 `feat(editor): …`

### Task 8: 多文件重构窗口

**Files:** Modify `ComposerPanel.tsx`；Create `components/ComposerPanel.css`；Test 新建 `ComposerPanel.test.tsx`

- [ ] 测试：标题 `多文件重构`；分析前是一处空状态且没有左右分栏；分析后左侧列出文件与 `+N −M`、右侧是 `DiffView`；`⌘↩` 开始分析；Esc 与关闭按钮关闭；`plan.status` 不直接显示英文。
- [ ] 实现并提交 `feat(ui): …`

### Task 9: 性能页

**Files:** Modify `MetricsDashboard.tsx`；Create `components/MetricsDashboard.css`；Test 新建 `MetricsDashboard.test.tsx`

- [ ] 测试：分类按钮是 `.mc-filter`；没有 `Renderer FPS`、`Heap`、`OS Mem`；数值带状态名的读屏文字；读取失败显示原因。
- [ ] 实现并提交 `feat(ui): …`

### Task 10: 侧栏面板与文件树

**Files:** Modify `SearchPanel.{tsx,css}`、`GitPanel.{tsx,css}`、`SettingsView.{tsx,css}`、`Debugger/DebugPanel.tsx`、`Debugger/DebugToolbar.tsx`、`App.tsx`；Create `components/searchExcerpt.ts`；Test 对应测试与 `searchExcerpt.test.ts`

**Interfaces — Produces:** `excerpt(text: string, query: string, lead = 10): string`

- [ ] 测试：命中在第 40 个字符时，结果以 `…` 开头且命中在前 12 个字符内；命中靠前时原样；同一行两次命中只有一行、两处高亮、计数仍为 2；调试面板只有一个启动按钮；切到搜索再切回，资源管理器的展开状态还在。
- [ ] 实现：Explorer 一直挂着，用 `hidden` 隐藏。
- [ ] 提交 `feat(ui): …`

### Task 11: 状态栏、徽章、文件图标

**Files:** Modify `StatusBar.{tsx,css}`、`LSP/LSPStatus.{tsx,css}`、`ActivityBar.css`、`McIcons.tsx`、`VirtualFileTree.tsx`、`EditorTabs.tsx`、`CommandPalette.tsx`；Create `components/fileType.ts`；Test `StatusBarView.test.tsx`、`fileType.test.ts`、`McIcons.test.tsx`

**Interfaces — Produces:** `fileType(name: string): { Icon: React.FC<McIconProps>; color: string }`（代码、标记、样式、配置、文档、测试、图片、其他）

- [ ] 测试：`tasks.test.ts` → 烧瓶、`a.ts` → 代码、`package.json` → 花括号、`x.unknown` → 空白文件；状态栏只出现一次语言名；分支名有 `title` 且可收缩。
- [ ] 实现并提交 `feat(ui): …`

### Task 12: Monaco

**Files:** Create `build/monacoChinese.ts`（Vite / esbuild 插件）、Modify `vite.config.ts`、`CodeEditor.tsx`、`styles/editor.css`；Test `src/test/unit/main/monacoChinese.test.ts`、`CodeEditor.test.tsx`

**Interfaces — Produces:** `buildMessageTable(devBundle: string, zhBundle: string): Record<string, string>`；`monacoChinese(): Plugin`；`monacoChineseEsbuild(): esbuild Plugin`

- [ ] 测试：从包里真实文件得到的表有 `Find → 查找`、`Cut → 剪切`、`Command Palette → 命令面板`；转换后的 `nls.js` 里 `localize('x','Find')` 返回中文，没有译文时返回原文，`{0}` 仍被替换。
- [ ] 测试：编辑器宽 500 时小地图关闭、700 时按属性打开；创建时带 `fixedOverflowWidgets: true`。
- [ ] 实现并提交 `feat(editor): …`

### Task 13: 验收

- [ ] 三份 `tsc`、lint、全量测试、构建；`walk.js` 全量走查；用 `show-*.js` 重拍并逐张看；`facts.js` 重测 1 节的数字，浅色主题对比度 0 处低于 4.5。
- [ ] 全新审查者复核 `b4fbc6d..HEAD`，按 receiving-code-review 处理，提交修复。
