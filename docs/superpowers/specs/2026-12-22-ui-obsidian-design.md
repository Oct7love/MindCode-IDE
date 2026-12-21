# MindCode 界面重构（Precision Obsidian）设计文档

- 日期：2026-12-22　状态：**已批准（2026-12-22，附 12 条修正，见第 11 节；实施者审阅后的补充决定见第 12 节）**
- 视觉与尺寸依据：`2026-12-22-ui-obsidian-brief.md`（用户原始规格，下称“规格”）。本文件不重复规格里的数值，只写：仓库现状、落地方式、与规格的出入和取舍、验证方式。
- 两份文件有出入时：数值以规格为准，取舍以本文件第 7、11、12 节为准（后面的节优先）。

## 1. 意图

把 MindCode 的界面从“多套历史主题层层覆盖、观感廉价”改成一套统一、克制、桌面原生的深色体系（Precision Obsidian），质量对标 Cursor / Linear / Zed / Raycast / Claude Desktop。用户要的是**根治**：只有一套设计变量、没有靠 `!important` 互相压制的样式层、没有 Emoji 图标、没有框套框，而且所有现有功能照常工作。

## 2. 目标、非目标、反目标

**目标**

1. `src/renderer/styles/tokens.css` 成为 `--mc-*` 的唯一定义处，默认外观即规格第四节的 Obsidian。
2. 规格第六节 A–G 各区域按规格重做（DOM、间距、边框、图标一起改，不是只换颜色）。
3. macOS 与 Windows/Linux 的标题栏互斥渲染；快捷键按平台显示。
4. 实际渲染到的界面里没有 Emoji 或符号字形充当图标。
5. 1920×1080 到 800×600 之间不溢出、不挤压；编辑器宽度不低于 380px。
6. 现有功能与测试不退化（聊天流、工具调用、模式与模型切换、文件树、Git、终端、Monaco、主题切换）。

**非目标**

- 不新增业务功能（克隆仓库、账户系统、输出面板等，见第 7 节）。
- 不重新设计规格没提到的面板（Git、搜索、调试、扩展、设置、命令面板）的布局；它们只做“颜色经由统一变量、去 Emoji、不再有突兀色块”。
- 不清理与本次无关的未使用组件；不新增依赖；不改 `package.json`。
- 不处理 `docs/audits/` 里记录的既有缺陷（熔断器、sql-wasm 路径等）。

**反目标（做到了也算失败）**

- 在旧样式上再叠一层覆盖样式；继续新增 `!important`。
- 用写死的假数据或点了没反应的按钮凑出规格里的入口。
- 为了好看删掉现有功能入口，或破坏 `data-testid` 与冒烟脚本依赖的类名。

## 3. 现状（2026-12-22 在 `f98ad66` 上实测）

**样式加载链**：`main.tsx` 先导入 `./App`，后导入 `tokens.css` 和 `global.css`，所以实际顺序是 `App.tsx` 里的 `mindcode-tokens.css`、`main.css`（内部再引入 tailwind、`cursor-theme.css`、`design-tokens.css`、`chat-tokens.css`、`cursor-premium.css`、`theme-sync.css`、`micro-interactions.css`）、`animations.css`、`chat-tokens.css`、`ai-panel.css`、`components.css`、`markdown.css`、`editor.css`，再加各组件自带的 CSS，**最后才是 `tokens.css` 和 `global.css`**（构建产物里 `tokens.css` 的内容排在合并样式表的末尾）。也就是说现有 `tokens.css` 里那套偏灰的 `:root` 变量在同名时反而胜出。

- 按导入关系可达的 CSS 有 52 个文件、约 19,500 行；另有 21 个 CSS 文件（约 7,000 行）没有任何地方引入，其中包括 `vscode-theme.css`、`design-system-v2.css`、`variables.css`、`variable-aliases.css`、`base.css`、`index.css`，以及 `ActivityBar.css`、`WelcomePage.css`、`Sidebar.css`、`FileExplorer.css`、`Terminal.css`、`CommandPalette.css`。
- 同一个区域被写了三遍：例如 `.activitybar`、`.tabs-wrapper`、`.welcome`、`.sidebar-title` 同时出现在 `main.css`、`cursor-premium.css`（全文件 401 个 `!important`）、`theme-sync.css` 里。`editor.css` 另有 201 个 `!important`。
- 变量家族并存：`--color-*`（1,983 处引用）、`--space-*`（568）、`--font-*`（391）、`--cursor-*`（363）、`--chat-*`（282）、`--vscode-*`（280）、`--radius-*`（238）、`--mc-*`（195）、`--premium-*`（117）等。CSS 里另有约 1,400 个写死的十六进制颜色。
- **现有的 `--mc-*` 与规格同名不同义**：`mindcode-tokens.css` 里 `--mc-space-1` 是 2px（规格是 4px），`--mc-space-4` 是 8px（规格 16px），`--mc-bg-overlay` 是半透明黑色遮罩（规格是浮层底色 `#1D2029`），`--mc-text-muted` 是 `#4e4e4e`。直接替换定义会让 195 处旧引用的间距悄悄翻倍。

**主题系统**：`utils/themes.ts` 有 64 套主题（42 深色、20 浅色、2 高对比）。`applyTheme()` 把每套主题的 `--vscode-*`、`--bg-*`、`--color-*` 以**内联样式**写到 `<html>` 上，优先级高于任何样式表；入口是应用菜单（`theme:change`）和设置。默认主题 `mindcode-dark` 的颜色是 `#07070a / #0d0d10 / #111114` + 紫色 `#8b5cf6`。Monaco 主题在 `CodeEditor.tsx` 里按 `theme-changed` 事件动态注册；`services/monacoThemes.ts` 没有人引用。

**实测尺寸与颜色**（隐藏窗口跑真实构建，1440×900）：标题栏 28px、底色 `#252526`（与其余区域的近黑色明显不是一套）；状态栏 20px；标签栏 32px；文件树行高 22px；侧栏 200px；AI 面板 380px；ActivityBar 44px。窗口 800px 宽时编辑器只剩 172px，欢迎页内容被裁切。

**标题栏**：`main/index.ts` 用 `frame: false` + `titleBarStyle: "hidden"`，没有设 `trafficLightPosition`；`TitleBar.tsx` 不分平台，一律渲染左侧菜单按钮和右侧最小化 / 最大化 / 关闭三键。macOS 上系统红绿灯与自绘三键同时存在，红绿灯还压在菜单按钮上。搜索框固定显示 `Ctrl+P`。渲染进程目前拿不到平台信息（preload 没有暴露）。

**字体**：`index.html` 从 Google Fonts 加载 Inter，但生产构建里被 CSP 拒绝（控制台有 `Refused to load the stylesheet`），所以 Inter 实际没有加载，界面用的是系统字体。

**规格点名的文件里，有三个不在渲染路径上**：`ChatComposer.tsx`、`ModeSelector.tsx`、`MessageItem.tsx` 没有被任何已渲染的组件使用。真正的输入框、模式下拉、用户消息都内联写在 `UnifiedChatView.tsx`（566 行）里，类名是 `.ai-composer*`、`.ai-mode-*`、`.unified-msg-*`；助手消息在 `AssistantMessage.tsx`，其下是 `ThinkingUI`、`ThinkingBlock`、`ToolBlock`；聊天里的代码块由 `MarkdownRenderer.tsx` 渲染（`AIPanel/CodeBlock.tsx` 只是被导出、没有被渲染）。`ChatView`、`MessageList`、`MessageBubble`、`UserMessage`、`QuickActions`、`ActionBar` 同样只是被导出、没有被渲染；“多文件修改汇总”（`MultiFileChanges`、`DiffPreview`、`useMultiFileEdit`、`message.fileChanges`）也只存在于这条没人渲染的路径上，正在运行的路径里唯一的多文件审查是 Agent 模式的检查点提示条（全部回滚 / 全部确认）。

**输入框现状**：正在运行的输入框只支持粘贴图片，不支持拖拽；它的 “+” 按钮打开的是上下文选择器，不是文件选择。发送出去的用户消息不保存当时引用的上下文（`useChatEngine.ts` 里只存正文和图片）。底部面板的“问题”页签目前永远是空的（`DiagnosticsPanel` 里设置诊断数据的地方是个 TODO）。

**规格描述与现状不符的两处**：ActivityBar 顶部没有“被裁切的白底大 Logo”（当前代码和截图里都没有）；面包屑当前根本没有渲染（`Breadcrumb.tsx`、`BreadcrumbNav.tsx` 没人用）。

**Emoji 与字形图标**：导入可达的文件里有 227 个 Emoji（`ContextPicker` 26、`ToolBlock` 17、`CommandPalette` 13、`ExtensionMarketplace` 13、`LSPStatus` 13、`ThinkingUI` 11、`ModelPicker` 8 …），另有 `∞ ☰ ⚙ ◇ ⎇ ○ △ ✓ ✕` 这类符号字形在当图标用。不可达的文件里还有 289 个。

**规格里需要真实数据或新行为的条目**（不只是换样式）：文件树的 Git 状态字母（树目前没有 Git 数据，但 `git.status` IPC 已有）；面包屑；标题栏的三个面板开关；编辑器低于 380px 时自动折叠 Explorer；Explorer 标题栏的新建 / 刷新 / 全部折叠；欢迎页的“克隆 Git 仓库”（仓库里没有任何克隆能力）；ActivityBar 的“账户”（现有按钮没有点击处理，也没有账户系统）；底部面板的“输出”页签（没有数据来源）；状态栏的“错误与警告数”“AI 服务状态”（没有找到现成的数据来源）。

**对比度**：规格写 `--mc-text-muted: #6E7585` 对比度约 4.55:1，实算在 `--mc-bg-app` 上是 4.24:1，在 Composer 底色上是 3.80:1，在浮层底色上是 3.52:1，全部低于规格自己要求的 4.5:1。主文字（15.1–16.9）和次级文字（6.3–7.6）没有问题。

**测试与冒烟对界面的依赖**：e2e 用 `data-testid`（`activity-explorer`、`activity-search`、`editor-tab-*`、`editor-area`、`command-palette`、`status-bar`、`tree-node-*`）和文字（`UTF-8`、`TypeScript`、`main`、模型名）；隐藏窗口冒烟脚本用类名 `.ai-composer-input textarea`、`.ai-composer-stop`、`.ai-mode-trigger`、`.ai-mode-option(-label)`、`.ai-model-trigger`、`.ai-model-option(-name)`、`.ai-ctx-btn[title="新建对话"|"历史对话"]`、`.unified-messages .unified-msg-user`、`.chat-fab`，以及 `.unified-confirm-dialog`、`.unified-confirm-actions button`、`.tree-header`、`.sidebar-body`、`.welcome-recent-item`、`.code-block-content.clickable`、`.message-plan`、`.ai-composer-img`。

## 4. 约束

- 分支 `feat/model-providers`（模型精简第一期，9 个提交，未推送）的最终审查和收尾还没做完；界面工作要用到它的模型目录，所以叠在它上面。
- **另一个会话（“MindCode-IDE 全项目深度审计”）此刻仍在同一个工作目录、同一个分支上工作**，`docs/audits/RESUME.md` 也由它维护。所以界面工作不能在这个目录里切分支，也不改 `RESUME.md`。
- 用户未提交的 `package.json`、`scripts/`、`docs/audits/` 里已有的文件不暂存、不修改。
- 只在本机提交，不推送。提交信息用中文，格式 `类型(范围): 说明`。
- `npm run lint` 的警告上限 555 不能调；新函数写返回类型；测试不发真实请求、不监听端口。
- 这台机器的沙盒开不了可见的 Electron 窗口，也连不了 127.0.0.1：官方 Playwright e2e 跑不了，真实窗口只能由用户在系统终端里启动。隐藏窗口跑真实构建并截图是可行的（已用它拍了改造前的基准图）。
- 没有 Windows / Linux 机器。

## 5. 做法比较

**A. 统一变量 + 一层只减不增的兼容映射，按区域重建（采用）**
`tokens.css` 是 `--mc-*` 的唯一来源。新增一个 `legacy-bridge.css`，把所有仍被引用的旧变量名各定义一次，值一律指向 `--mc-*`（颜色类）或保留现值（间距、圆角、字号、时长这类不造成色差的）。删掉互相覆盖的主题层和从未加载的文件。规格点名的区域在各自组件的 CSS 里直接用 `--mc-*` 重写，同时删掉全局文件里对应的旧规则。规格没提到的面板通过映射自动得到正确的颜色，不重写。每重建一个区域，映射里它用到的旧名就可以删掉一批。
代价：过渡期内旧变量名还在（但只有一处定义、不会再打架）。

**B. 全量改名**：把约 4,900 处旧变量引用全部改成 `--mc-*`，旧文件全删。结果最干净，但改动量是 A 的两三倍，而且大部分落在规格没提到、也没有视觉验收标准的面板上，回归风险高、难以审查。不采用；A 做完后剩余的映射可以另立一项慢慢清。

**C. 末尾追加一层覆盖样式**：最快，但这正是规格禁止的做法，也是现状混乱的成因。不采用。

## 6. 设计

### 6.1 样式体系

- `styles/tokens.css`：规格第四节原样写入（唯一的出入是 11.2 的两个文字色）。规格在正文里给出、但没有命名的颜色（搜索框底色 `#14171F`、AI 正文 `#D4D8E4`、行号 `#4B5263`、用户消息边框、面包屑底边、缩进引导线等）一律补成具名的 `--mc-*` 变量。规则：**重建过的组件 CSS 里不出现颜色字面量**，只引用变量——这是其他主题还能工作的前提。可以按需补充中间档的间距 / 字号变量，但不得改规格已有变量名的值。
- `styles/legacy-bridge.css`：旧变量名的唯一定义处，紧跟 `tokens.css` 加载。
- 旧的 `--mc-*`（同名不同义）不能靠映射解决：第一阶段把这 195 处引用逐一改成新变量或等值写法，然后删除 `mindcode-tokens.css`。
- 删除：`mindcode-tokens.css`、`design-tokens.css`、`chat-tokens.css`、`cursor-theme.css`、`theme-sync.css`、`cursor-premium.css`，以及从未加载的 `vscode-theme.css`、`design-system-v2.css`、`variables.css`、`variable-aliases.css`、`base.css`、`index.css`。删除 `cursor-premium.css` / `theme-sync.css` 之前，逐条确认里面的规则要么属于将被重建的区域，要么已经搬到对应组件的 CSS 里。
- 保留并瘦身：`global.css`（只剩 reset 与滚动条）、`main.css`（只剩工作台骨架）、`components.css`、`ai-panel.css`、`editor.css`、`animations.css`、`micro-interactions.css`、`markdown.css`。区域重建时，把该区域的规则从这些全局文件移到组件自己的 CSS（`ActivityBar.css`、`WelcomePage.css`、`Sidebar.css` 等现成但未被引入的文件名直接复用并引入）。
- `!important` 只允许留在覆盖 Monaco 内部样式确实绕不开的地方，逐条保留理由；总数必须下降，不得新增。
- `index.html` 的内联底色、加载指示器颜色和主进程窗口的 `backgroundColor` 改成 Obsidian 的 `--mc-bg-app`，避免启动闪色。

### 6.2 主题

- Obsidian 取代 `mindcode-dark` 成为默认外观（主题 id 不变，已保存的设置继续有效；显示名改为“MindCode Obsidian”）。它的值只存在于 `tokens.css`：应用这套主题时不写内联 `--mc-*`，让样式表生效。
- 其余 63 套主题继续可用：`applyTheme()` 由同一组基础色（背景三档、文字三档、边框、强调色、明暗类型）推导出整套 `--mc-*` 并内联写入；旧变量家族经由映射跟随，不再各自内联一份（映射没有覆盖到的 `--vscode-*` 仍按主题写入）。
- Monaco：每套主题的编辑器底色必须等于该主题的 `--mc-bg-editor`。Obsidian 另按规格 E.3 定制行号、当前行、选区、Diff 颜色和 6px 滚动条。
- 只有 Obsidian 是逐像素调过并完整验收的；其余主题保证“可用、不出现半深半浅”，抽查一套浅色和一套其他深色。

### 6.3 外壳（标题栏、ActivityBar、状态栏、布局）

- `main/index.ts`：保留 `frame: false` + `titleBarStyle: "hidden"`，macOS 加 `trafficLightPosition: { x: 12, y: 11 }`（已核对所装 Electron 30.5.1 的类型定义）。
- 平台判断：渲染进程新增一个小工具（由 `navigator` 判断 mac / win / linux），外加规格 7.2 要的快捷键格式化函数（`Mod+P` → `⌘P` 或 `Ctrl+P`）。不新增 IPC。界面上所有快捷键文字都走这个函数。
- `TitleBar.tsx`：macOS 左侧留 72px、不渲染自绘三键、不渲染菜单按钮（系统菜单栏已有）；Windows / Linux 从 12px 起放 Logo、应用菜单按钮、工作区名，右侧放 42×36 的三键。中间搜索入口和右侧三个面板开关按规格 A.3 / A.4，开关接到现有的面板状态。
- `MindCodeLogo.tsx`：按规格 A.2 重画，去掉滤镜、渐变、投影，16–38px 都清晰。
- `ActivityBar.tsx`：按规格 B。Git 角标显示真实的改动文件数。
- `StatusBar`：按规格 G.2 的尺寸与内边距，字形图标换成 SVG。
- `usePanelLayout.ts`：默认宽度和拖拽范围按规格（Explorer 228 / 180–360，AI 368 / 320–520），ActivityBar 宽度常量改 44。新增自动折叠：编辑器将低于 380px 时先收起 Explorer；窗口变宽后，只有“被自动收起”的才自动恢复，用户手动收起的不动。这段判断写成纯函数。分割线按规格 7.1。
- 去掉右下角的悬浮按钮 `.chat-fab`（见 7.8）。

### 6.4 Explorer、欢迎页、编辑器区

- 侧栏标题栏 34px；Explorer 悬停时出现新建文件、新建文件夹、刷新、全部折叠，全部接现有的文件操作与树状态。
- 文件树按规格 C.3：行高 24px（`VirtualFileTree` 的行高常量同步改）、缩进引导线、选中态、右侧 Git 状态字母。Git 数据来自现有的 `git.status`，在打开工作区、保存文件、刷新文件树、窗口重新获得焦点、Git 面板操作后刷新。
- 未打开文件夹时的空状态按规格 C.4。
- 欢迎页按规格 D 重做；没有打开文件时不渲染标签栏。“开始”列表见 7.3。最近项目继续用现有的 `recentWorkspaces` 服务。
- 标签栏按规格 E.1。
- 面包屑：新接入一个只显示路径的面包屑（工作区相对路径逐级 + 文件名），28px，仅在有打开的文件时显示。不做符号大纲。
- 底部面板页签栏 30px，页签见 7.5。

### 6.5 AI 面板

- 面板头 34px：左侧是当前对话标题，点击展开历史；右侧四个 24×24 无底色按钮——新建、历史、更多、关闭。“更多”里放现有 store 已支持的操作：重命名、清空、删除当前对话。Agent 模式的“可回滚修改”提示条改用样式类和变量，去掉内联颜色和 ⚡。
- 空状态按规格 F.2：贴近输入框的一行引导加 2–3 条建议；点击建议把对应的起始提示填进输入框（真实行为，不是装饰）。文案随模式变化。
- 输入框：把 `UnifiedChatView.tsx` 里内联的输入区和模式下拉抽出来，放进 `ChatComposer.tsx` 和 `ModeSelector.tsx`（替换掉这两个文件里现在没人用的旧实现），`UnifiedChatView` 只负责编排。结构按规格 F.4：唯一一层圆角表面，内部三层无边框。**保留现有类名** `.ai-composer*`、`.ai-mode-*`、`.ai-model-*`。附件入口见 7.12。
- 消息：用户消息按规格（单层块，上方是引用文件的小标签）；助手消息无气泡；思考与工具调用是 11.5px 的可折叠追踪条；代码块带语言 / 文件栏与复制、应用；多文件修改汇总卡片沿用现有的 `MultiFileChanges` 数据与接受 / 拒绝逻辑。
- `ModelPicker`：Emoji 换成按模型家族区分的抽象几何图标（不使用厂商商标图形）。模型数据仍来自 `src/shared/models/catalog.ts`。
- 同一面板内的 `ContextPicker`、`ContextChip`、`ConversationList`、`QueueIndicator`、`ConfirmDialog`、`DiffBlock`、`DiffPreview`、`WriteFileToolBlock`、`CodeBlock`：去 Emoji、颜色走变量、边框不嵌套。
- 没有被渲染、且是上述组件旧版重复实现的文件，在抽取完成后删除（见 7.9）。

### 6.6 规格没提到的面板

Git、搜索、调试、扩展、设置、命令面板、LSP 状态、编码选择、任务运行、插件面板：颜色经映射统一；Emoji 和字形图标换成 SVG；不改布局。验收看每个侧栏页签和命令面板的截图里没有突兀的色块和残留的旧边框。

### 6.7 图标与文案

- 图标全部写在仓库内（扩充现有的 `components/icons.tsx`），统一线性风格、描边 1.55px、`currentColor`，不引入图标库。
- 界面语言统一为中文（`Explorer` → 资源管理器，`Open Folder` → 打开文件夹，`Problems` → 问题 …），专有名词保持标准写法（Git、Agent、Diff、UTF-8、TypeScript），中西文之间留空格。`data-testid` 不变。
- 界面上出现的每个快捷键都必须真的能触发；触发不了的不显示。

## 7. 与规格的出入和我的取舍

1. **辅助文字颜色**：规格给的 `#6E7585` 实算达不到它自己要求的 4.5:1。具体色值已由 11.2 定为 `#858D9F`，并同步把次级文字调到 `#A6ADBC`。
2. **主题**：保留全部 64 套，不做成“只有 Obsidian”。理由：规格要求不得删除现有功能入口。代价是其余主题只保证可用。
3. **欢迎页不放“克隆 Git 仓库”**：仓库里没有克隆能力，做出来是主进程的新功能（新 IPC、参数安全、进度与失败处理），应单独设计。“开始”列表为：打开文件夹、新建 AI 对话、打开终端。
4. ~~ActivityBar 的账户按钮保留并显示为禁用~~ → 已被 11.4 取代：不渲染账户按钮。
5. **底部面板没有“输出”页签**：只有终端、问题、性能三个有真实内容的页签。
6. **状态栏的错误 / 警告数和 AI 服务状态**：实施时先找真实数据来源；找不到就不显示，并在收尾报告里列出。
7. **Windows / Linux 标题栏保留应用菜单按钮**：无边框窗口下它是打开应用菜单（含主题切换）的唯一入口。
8. **去掉 `.chat-fab` 悬浮按钮**：标题栏的 AI 面板开关和快捷键已经覆盖它，悬浮按钮是网页后台的习惯。
9. **AI 面板的实际改动位置**：规格点名的 `ChatComposer.tsx` / `ModeSelector.tsx` / `MessageItem.tsx` 当前没有被渲染。做法是把正在运行的实现抽取进前两个文件；`MessageItem.tsx` 以及 `ChatView`、`MessageList`、`MessageBubble`、`UserMessage`、`QuickActions`、`ActionBar` 这些没人渲染的重复实现，确认无引用后删除。其他无关的未使用组件不动。
10. **字体**：不从网络加载字体，删掉被 CSP 拦掉的 Google Fonts 链接；字体栈按规格，另在 `SF Pro Text` 之后加 `Segoe UI`（否则 Windows 上西文会落到微软雅黑的拉丁字形）。不打包 Inter。
11. **图标库**：不引入 Lucide / Codicons 依赖，图标写在仓库内。
12. **行号颜色**按规格用 `#4B5263`（约 2.3:1），作为 4.5:1 规则的例外保留；当前行行号是 `#9BA1B0`。
13. **规格 B.2**（移除 ActivityBar 顶部被裁切的白底 Logo）：当前构建里不存在，无需处理。
14. **附件入口只出现一次**，放在输入框底部工具栏右侧（规格在顶层和底层各提了一次）；点击后选图片，走现有的图片粘贴 / 拖拽同一条处理路径。
15. **原生红绿灯与真实 Windows 窗口**我验证不了（见第 8 节），需要用户自己看一眼。

## 8. 验证

**每个任务**：逻辑先写失败的测试再实现——快捷键格式化、平台判断、自动折叠判断、主题到 `--mc-*` 的推导、Git 状态到文件树的映射、标题栏按平台互斥渲染、无文件时不渲染标签栏。纯样式改动用下面的真实构建检查代替单元测试。

**守卫测试**（长期保留）：

- 变量对比度：正文、次级、辅助文字在所有背景变量上 ≥ 4.5:1（行号除外）。
- 无图标字形：从 `main.tsx` 沿导入关系可达的源文件里，不出现 Emoji 和符号图标字形；`⌘ ⌥ ⇧ ⌃ ↵` 等键帽符号和普通排版符号除外。
- `--mc-*` 只在 `tokens.css` 里定义；旧变量名只在 `legacy-bridge.css` 里定义。
- 每套主题的 Monaco 底色等于它的 `--mc-bg-editor`。
- `!important` 总数不超过记录的基线，且逐阶段下降。

**每个阶段结束**：`npm run lint`、`npm test`、`npm run build` 全过；隐藏窗口跑真实构建，对三种状态（欢迎页、打开仓库并开文件与终端、AI 对话含流式回复 / 工具调用 / 代码块 / 模式与模型下拉）在 1920×1080、1440×900、1280×800、1024×768、800×600 截图，并用脚本断言：页面无横向溢出、编辑器宽度 ≥ 380、Monaco 底色与容器底色相等、各区域高度等于规格值、控制台无新增报错。Windows 布局通过把渲染进程的平台信息改成 Windows 后重载来截图。改造前的基准图已存 17 张，但那一轮脚本没点中文件，**没有一张打开了代码文件，也没有 1920 宽的**；第一阶段先修脚本，在未改动的构建上补拍。

**我验证不了、需要用户做的**：系统红绿灯的实际观感（我只能读取按钮位置并截网页内容）；真实 Windows / Linux；真实 API Key 下的对话；官方 Playwright e2e。收尾时给出在系统终端里的操作步骤。

## 9. 分期与提交

- 新分支 `feat/ui-obsidian`，从 `feat/model-providers` 顶端（`f98ad66`）拉出，放在独立的 git worktree 里做（`.claude/worktrees/` 下，沿用仓库已有的做法），不动当前工作目录正在用的分支。依赖通过链接主目录的 `node_modules` 解决，不重新安装。`feat/model-providers` 之后若有新提交（例如审查修复），本分支变基跟上。合并顺序：先 `feat/model-providers`，后本分支。
- 本设计文档和规格存档先以未跟踪文件的形式放在主目录，开工时作为新分支的第一个提交。
- 按规格第八节的五个阶段推进，每个阶段单独写一份实施计划（先写第一阶段的；后面阶段的细节取决于前一阶段清理出来的实际情况），每个任务一次本机提交。
- 第五阶段包含 6.6 的收尾、全量截图走查、独立代码审查。
- 改造前后的截图和冒烟脚本放在 `docs/audits/evidence-2026-12-22-ui/`（沿用不入库的惯例）。

## 10. 留给实施者决定

- 各图标的具体路径、Logo 的具体几何、模型家族图标的具体形状。
- `--mc-text-muted` 的最终色值（满足 7.1 的约束即可）、需要补充的中间档变量。
- 其余主题由基础色推导 `--mc-*` 的具体算法。
- 空状态的引导语和建议项的措辞；中文界面文案的具体用词。
- 文件夹是否显示“内部有改动”的标记；Git 状态刷新的节流方式。
- 映射里每个旧变量具体指向哪个 `--mc-*`（原则：按它当前的实际用途选最接近的角色，而不是按名字）。

## 附 A：PRODUCT.md 草案（确认后写入仓库根目录）

```markdown
# Product

## Register

product

## Users

每天在编辑器里工作数小时的开发者，在 macOS 或 Windows 桌面上使用。他们熟悉 VS Code、Cursor、Zed 这类工具，手一直在键盘上，注意力主要在代码和与 AI 的对话上。

## Product Purpose

MindCode 是 AI 原生的桌面 IDE：代码编辑、文件与 Git、终端，以及能读写项目的 AI 对话与 Agent 在同一个窗口里。成功的标准是开发者愿意把它当主力工具长时间开着，而不是试一下就关掉。

## Brand Personality

克制、精密、沉稳。像一件做工很好的工具：不抢戏，不讨好，每个细节都对得上。界面文案简短、直接、用中文，专有名词保持标准写法。

## Anti-references

- 大面积蓝紫渐变、霓虹发光、玻璃拟态、背景光晕。
- 用 Emoji 当功能图标或模型图标。
- 卡片套卡片、输入框套输入框。
- 网页后台模板感：悬浮操作按钮、过大的圆角、居中堆砌的大图标和口号。

## Design Principles

1. 外围收敛，中央聚焦：编辑器是视觉优先级最高的区域，其余区域为它让路。
2. 一套变量说了算：任何颜色、间距、圆角都来自同一处定义。
3. 入口必须是真的：界面上出现的按钮、快捷键、数据都对应真实的功能。
4. 原生优先：窗口控件、快捷键写法、密度都跟随所在平台的习惯。
5. 强调色只用来指路：当前位置、主操作、焦点、AI 状态，不做装饰。

## Accessibility & Inclusion

正文、辅助文字、占位文字的对比度不低于 WCAG AA（4.5:1）。尊重“减少动态效果”的系统设置。所有可点击的元素都能用键盘到达并有可见的焦点状态。
```

## 11. 用户批复的 12 条修正（2026-12-22）

批准方案 A，在 `.claude/worktrees/` 下的独立 worktree、`feat/ui-obsidian` 分支上推进；`PRODUCT.md` 只在新分支提交。以下各条优先于前文。

1. **先修走查脚本**：基准截图那一轮没有真正打开文件。第一阶段把隐藏窗口脚本修到能展开文件树、打开 `src/index.ts` 和至少两个标签页；此后每个阶段都要对真实的 Monaco 画布截图并断言底色一致。
2. **文字三级梯度**（取代 7.1）：`--mc-text-muted` 用 `#858D9F`（在全部背景上 4.89–5.88:1），`--mc-text-secondary` 由 `#9BA1B0` 改为 `#A6ADBC`（7.22–8.69:1），主文字 `#ECEEF4` 不变。
3. **切回默认主题时清理内联变量**：`applyTheme()` 应用或切回 Obsidian 时，清除 `<html>` 上此前其他主题写入的内联 CSS 变量。
4. **ActivityBar**（取代 7.4）：全部图标重画（现有调试图标路径残缺）；激活态只用左侧 2px 强调色竖条加 `rgba(255,255,255,0.06)` 底；**不渲染账户按钮**，底部只留设置。
5. **欢迎页**：页脚不得用绝对定位，窄高窗口下正常流式排布或滚动；已打开文件夹但没有打开文件时，“开始”列表改为优先引导“搜索并打开项目文件”（`⌘P` / `Ctrl+P`）和“新建 AI 对话”，不再提示打开文件夹。
6. **底部终端**：两层标题栏合并成一层 30px 页签栏（终端 / 问题 / 性能，右侧是清空与关闭）；去掉命令输入行的紫色圆角框和紫色斜体欢迎语，与终端底色融为一体。
7. **AI 对话流**：去掉 `YOU` 横条和 `✦ ASSISTANT` 胶囊；用户消息是单层 `--mc-bg-elevated` 圆角块，助手回复无气泡。AI 面板里的代码块默认不显示行号（或压到极窄）；`Accept` 的荧光绿、行内代码的暗红棕都改用变量。`ToolBlock` 和模式 / 模型触发器里的 Emoji 与字形全部换成 SVG。
8. **与模型目录衔接**：附件按钮跟随模型目录的 `capabilities.vision`，不支持时置灰并提示“当前模型暂不支持图片输入”；消息流里的报错块（`【供应商 · 模型】原因`、拒答提示）用 `--mc-danger-bg`、细边框和线性警告图标；`ModelPicker` 触发器做截断，下拉宽度 240–268px。
9. **其余侧栏面板的四处修正**（在 6.6 之上追加，不改业务布局）：扩展面板去 Emoji，列表里的 `Install` 改为次级描边按钮；设置面板把天蓝色统一成强调色、修复开关圆点溢出轨道、文案改中文；调试面板去掉 🐛、修复页签在窄栏里被截断；搜索面板去掉输入框的紫色发光框，给“替换”和 `Aa` 按钮留出间距。
10. **命令面板**：去掉内部输入框的独立圆角紫框，改为通栏加 1px 底边线；列表补上下内边距，末项不再被裁掉一半；右侧快捷键走平台格式化函数。
11. **状态栏诊断计数**（细化 7.6）：先看能否低成本从 Monaco 的 marker 服务读到真实的错误 / 警告数；没有可靠来源就不显示。“索引失败”等状态前的字形图标换成 SVG。
12. **`.chat-fab`**：同意移除；冒烟脚本副本改用标题栏的 AI 面板开关。

## 12. 实施者审阅后补充的决定（我的取舍，可被推翻）

1. **多文件修改汇总卡片**：正在运行的路径里没有“从回复里解析出多文件改动”这回事，只有 Agent 检查点。卡片由 **Agent 检查点**驱动——文件已经写入，“拒绝”是回滚、“接受”是确认检查点，沿用现有的回滚 / 确认逻辑；`+行数 / -行数` 只有在检查点里拿得到改动前后内容时才显示。不在 Ask / Plan 模式里新增“把回复写进磁盘”的路径。
2. **窄窗口规则**（窗口最小宽度仍是 800）：编辑器 ≥ 380px 是窗口宽度 ≥ 800 时的不变量，走查脚本在每个状态下都断言。空间不够时依次：先自动收起 Explorer；还不够就把 AI 面板的实际宽度压到放得下为止（下限 320，用户设定的宽度记着，变宽后恢复）。用户**主动**打开某一侧而放不下时，以最近一次主动操作为准，自动让出另一侧（例如 800 宽时按 `⌘B` 打开 Explorer，AI 面板自动收起）；被自动收起的一侧在空间恢复后自动回来，用户手动关掉的不回来。拖拽分割线时同样不允许把编辑器压到 380 以下。
3. **中文化范围**：渲染进程里所有可见文案（含 6.6 那些面板的标签、按钮、占位文字、空状态）；系统应用菜单的菜单项文字放在第五阶段改成中文，只改文字，不动角色和快捷键。
4. **附件按钮**是一处小的新行为：点击后选图片文件，和粘贴图片走同一个处理函数；拖拽图片的处理从没人用的旧实现里搬过来。“+” 现在承担的“添加上下文”改由规格里的 `@` 按钮承担。
5. **用户消息上方的引用文件标签**需要一处数据改动：发送时把当时引用的上下文（类型、名称、路径）作为可选字段随用户消息一起保存；旧对话没有这个字段，就不显示标签。
6. **“问题”页签**保留（它是现有入口）。如果第 11.11 条的 marker 数据接得上，同一份数据也喂给它；接不上就维持现状，并在收尾报告里写明它是空的。
7. **样式加载顺序**：`main.tsx` 改为先导入 `tokens.css`、`legacy-bridge.css`、`global.css`，再导入 `./App`。
