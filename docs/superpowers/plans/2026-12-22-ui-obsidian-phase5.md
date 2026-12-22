# 界面重构第五阶段：其余面板收尾、覆盖层清理与最终验收 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把还停留在旧样子的搜索、源代码管理、调试、扩展、设置五个侧栏面板和其余零散组件收进同一套体系；清掉最后两层带 `!important` 的全局覆盖；系统菜单中文化；可达源码里的图标字形降到 0；完成全量实机走查与整分支审查。

**Architecture:** 每个面板只改外观与文案，不动业务布局和数据来源：图标换成 `McIcons`，按钮换成 `controls.css` 的 `.mc-button` / `.mc-icon-button`，颜色只用 `--mc-*`，样式搬进面板自己的 CSS 并删掉全局表里对应的旧规则。Monaco 各浮层的配色改由 Monaco 主题的 `colors` 提供（默认主题在 `monacoObsidianTheme.ts`，其他主题在 `monacoTheme.ts` 的 `buildMonacoTheme`），不再靠 CSS 强压。最后删除 `cursor-premium.css`、`theme-sync.css`。

**Tech Stack:** React 18、Monaco 0.52、Vitest + Testing Library（jsdom）、Electron 30.5.1。

**Spec:** `docs/superpowers/specs/2026-12-22-ui-obsidian-design.md`（6.6、6.7、11.9、12.3）；用户规格 `docs/superpowers/specs/2026-12-22-ui-obsidian-brief.md` 第二节（纪律与禁令）、第五节（样式收敛）、第七节（响应式与语言）、第九节（验收）。

## Global Constraints

- 不新增依赖，不改 `package.json`；不新增 `!important`；`ratchets.test.ts` 的两个基线只降不升（当前 365 / 83），本阶段结束时图标字形基线为 0。
- `npm run lint` 0 错误、警告 ≤ 462；新函数写返回类型；提交只在本机，信息格式 `类型(范围): 说明`（中文）。
- 命令前加 `export PATH=/opt/homebrew/opt/node@20/bin:$PATH`；每条命令先 `cd` 到 worktree 根。
- 组件 CSS 里不写颜色字面量，只用 `--mc-*`（文件类型色、语法色等“数据”除外）。
- **涉及样式的结论必须有实机证据**（走查脚本读计算样式或看截图）；改全局样式表后，用两次走查的截图做像素对比确认没有牵动无关区域。
- 不改业务逻辑、IPC、数据来源；不删除任何功能入口；`data-testid` 不变。扩展、设置等面板里现有的数据（推荐列表、下载量、评分）原样显示，不编造。
- 界面文案用中文，专有名词保持标准写法（Git、Open VSX、Tab、Markdown、TypeScript）；快捷键文字经 `formatShortcut`，且必须真的能触发。
- 强调色只用于当前项指示、主操作按钮、聚焦与 AI 状态：列表里成排的操作按钮一律用次级样式（`.mc-button`），一屏最多一个主按钮（`.mc-button--primary`）。
- `src/main/**` 只改 Task 8 列出的菜单文字。

## Review Focus

1. 设置项的值很长、说明很长，或侧栏被拖到 180px —— 期望开关、输入框不被挤出面板，开关圆点始终在轨道内。（Task 1 测试 + Task 10 走查）
2. 扩展列表为空、加载失败、名称很长 —— 期望有明确的空状态 / 失败说明，按钮不被名称挤走。（Task 2 测试）
3. 调试面板在 228px 宽时三个页签都看得全，没有调试会话时各页签的空状态不重复堆叠。（Task 3 测试 + Task 10 走查）
4. 其他主题（浅色、高对比）下 Monaco 的补全、悬停、查找、右键菜单 —— 期望文字与底色有足够对比，不出现“深色浮层盖在浅色编辑器上”。（Task 7 走查）
5. 删除 `cursor-premium.css` / `theme-sync.css` 之后，任何还在渲染的元素不应失去样式。（Task 9：删除前后各跑一次走查并做像素对比）

---

### Task 1: 设置面板

**Files:**
- Modify: `src/renderer/components/SettingsView.tsx` 及其样式（样式在全局表里就搬到新建的 `SettingsView.css`）
- Test: `src/test/unit/components/SettingsView.test.tsx`（已有，增改）

**Interfaces:**
- 文案：搜索框占位“搜索设置”；分类 `全部 / 编辑器 / 索引 / Git`；每一项的标题与说明改成中文（标题：字号、Tab 宽度、自动换行、小地图、行号、自动索引、自动审查……以组件里实际的设置项为准，逐项翻译），下方的设置键名（如 `editor.fontSize`）保留英文、等宽、`--mc-text-muted`。
- 分类胶囊：当前项 `--mc-bg-active` 底 + `--mc-text-primary`，不是实心强调色。
- 开关：轨道 28×16，圆点 12×12，开启时轨道 `--mc-accent`、圆点用 `left` / `inset` 定位而不是固定的 `translateX`，任何宽度下圆点都在轨道内；是 `button[role="switch"][aria-checked]`。
- 数字输入：宽 56px，走 `controls.css` 的默认输入外观。

- [ ] **Step 1: 写失败的测试**：占位文字为“搜索设置”；四个分类按钮的文字；容器文字不含 `Font Size`、`Word Wrap`、`Search settings`；每个开关是 `role="switch"`，点击后 `aria-checked` 翻转并调用原有的保存逻辑（沿用现有测试的替身）；没有图标字形。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现；删全局表里设置面板的旧规则（`strip-selectors.mjs`）。
- [ ] **Step 4:** `npm test` 全过；构建后跑走查，探针：每个开关的圆点矩形完全落在轨道矩形内（含把侧栏拖到 180px 时）；天蓝色 `rgb(0, 122, 255)` 不出现在面板任何元素的计算样式里。
- [ ] **Step 5:** 提交 `feat(settings): 设置面板中文化，开关与分类改用强调色体系，修复开关圆点溢出`。

### Task 2: 扩展面板

**Files:**
- Modify: `src/renderer/components/ExtensionsPanel.tsx`、`ExtensionMarketplace.tsx`、`ExtensionMarketplace.css`、`PluginPanel.tsx`（及各自样式）
- Create: `src/test/unit/components/ExtensionsPanel.test.tsx`

**Interfaces:**
- 列表行：`McIcons.Extensions`（16px，`--mc-text-muted`）+ 名称（省略）+ 一行次要信息“下载 N · 评分 X”（数据原样，不用 ⬇ ⭐）+ 行尾 `button.mc-button`“安装”（已安装显示“已安装”且禁用，安装中“安装中…”）。
- 小节标题“推荐（Open VSX）”：11px、600、`--mc-text-muted`，不用全大写加宽字距。
- 底部“打开扩展市场”：`.mc-button`，`McIcons.Extensions` 图标。
- 扩展市场弹层（`ExtensionMarketplace`）：同样的行样式；标签（如“已验证”“警告”）用线性图标加文字；空列表、加载失败各有一句说明。
- 搜索框占位“搜索扩展”。

- [ ] **Step 1: 写失败的测试**：列表里每个安装按钮带 `mc-button` 类、不带 `mc-button--primary`；文字是“安装”；容器文字不含 `Install`、`Search extensions`、`RECOMMENDED`、`Open Marketplace`；没有图标字形；点击“安装”调用原有的安装处理；列表为空时有空状态文字。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现；`ExtensionMarketplace.css` 里的颜色字面量清零。
- [ ] **Step 4:** `npm test` 全过；走查截图确认一屏里没有成排的实心强调色按钮。
- [ ] **Step 5:** 提交 `feat(extensions): 扩展面板去 Emoji，安装按钮改为次级样式，文案中文化`。

### Task 3: 调试面板

**Files:**
- Modify: `src/renderer/components/Debugger/DebugPanel.tsx`、`BreakpointsView.tsx`、`VariablesView.tsx`、`CallStackView.tsx`、`DebugPanel.css`（及同目录其他视图）
- Create: `src/test/unit/components/DebugPanel.test.tsx`

**Interfaces:**
- 顶部工具行：`button.mc-button`“启动”（`McIcons.Debug` 图标）；有会话时原有的继续 / 单步 / 停止按钮改用 `McIcons`（需要的图标加进 `McIcons`：`Play`、`Pause`、`StepOver`、`StepInto`、`StepOut`、`Square`）。
- 页签：`变量 / 调用栈 / 断点`（以及组件里实际存在的其他页签），三个等宽、单行、不截断；激活项底部 1.5px `--mc-accent`；类名限定在 `.debug-tabs` 之内。
- 各视图的小标题（`VARIABLES` 等）与页签重复，删除；空状态一句话：“当前作用域没有变量”“没有调用栈”“还没有断点”。
- 没有调试会话时的空状态：`McIcons.Debug`（20px，`--mc-text-muted`）+ “没有正在进行的调试” + `button.mc-button.mc-button--primary`“开始调试”（这是面板里唯一的主按钮）。去掉 🐛。
- 断点行的 🔴 ⚪ 换成 8px 圆点（启用 `--mc-danger`，停用 `--mc-text-muted` 空心），✕ 换 `McIcons.Close`；变量树的 ▼ ▶ 换 `McIcons.ChevronDown/Right`。

- [ ] **Step 1: 写失败的测试**：三个页签文字；没有图标字形；没有会话时显示“没有正在进行的调试”和“开始调试”，点击调用原有的启动处理；容器文字不含 `Variables`、`Call Stack`、`No active debug session`。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** `npm test` 全过；走查探针：228px 宽时三个页签的 `scrollWidth <= clientWidth` 且都在面板内。
- [ ] **Step 5:** 提交 `feat(debug): 调试面板中文化并去 Emoji，页签在窄栏里不再截断`。

### Task 4: 搜索面板

**Files:**
- Modify: `src/renderer/components/SearchPanel.tsx`（及样式）
- Create: `src/test/unit/components/SearchPanel.test.tsx`

**Interfaces:**
- 搜索框占位“在文件中搜索”，右侧内嵌三个 20×20 的切换按钮（区分大小写 `Aa`、全字匹配、正则——以组件里实际有的为准），是 `button[aria-pressed]`，开启时 `--mc-bg-active` 底；与输入文字之间留 `--mc-space-1`。
- “替换”是输入框左侧的一个展开箭头按钮（`McIcons.ChevronRight`，展开时旋转），展开后第二行是替换输入框（占位“替换为”）；两行之间 `--mc-space-1`。
- 结果列表：文件行 24px（文件名 + 相对目录 + 匹配数），匹配行等宽 12px、命中处 `--mc-bg-selection`；“没有结果”“输入关键词开始搜索”两种空状态。

- [ ] **Step 1: 写失败的测试**：占位文字；切换按钮是 `button` 且 `aria-pressed` 随点击变化、仍然调用原有的选项处理；点击展开后出现“替换为”；容器文字不含 `Search in files`、`Replace`；没有图标字形（`▼`）。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** `npm test` 全过；走查探针：搜索框聚焦时边框为 `--mc-border-focus`、没有紫色 `rgba(139, 92, 246, …)` 光晕；选项按钮之间有间距（相邻矩形不相接）。
- [ ] **Step 5:** 提交 `feat(search): 搜索面板中文化，选项按钮收进输入框并留出间距`。

### Task 5: 源代码管理面板

**Files:**
- Modify: `src/renderer/components/GitPanel.tsx`（及样式，旧规则在 `components.css`）
- Create: `src/test/unit/components/GitPanel.test.tsx`

**Interfaces:**
- 分支行：`McIcons.GitBranch` + 分支名 + 行尾 `mc-icon-button`“刷新”（`McIcons.Refresh`）。
- 提交区：多行输入框（占位“提交说明”），下面一行右对齐两个按钮——`mc-button`“AI 审查”（横排，不再竖排）、`mc-button mc-button--primary`“提交”（没有暂存内容或说明为空时禁用）；原有的“生成提交说明”入口保留为输入框右上角的 `mc-icon-button`（`McIcons.Sparkle`，`title="用 AI 生成提交说明"`）。
- 分组标题“暂存的更改 N”“更改 N”，行尾的 `+` / `−` / 撤销用 `McIcons.Plus`、`McIcons.Minus`（新增）、`McIcons.Undo`，都是带 `aria-label` 的按钮。
- 文件行 24px：文件名 + 相对目录 + 状态字母（配色与文件树一致：M `--mc-warning`，A / U `--mc-success`，D `--mc-danger`）。
- 暂存、取消暂存、提交、撤销之后调用 `requestGitRefresh()`（第三阶段审查 M5）。
- 审查结果区的 ✓ ↩ 等字形换图标。

- [ ] **Step 1: 写失败的测试**（mock `window.mindcode.git`）：“AI 审查”按钮文字横排存在；“提交”在没有暂存内容时禁用；点文件行的暂存按钮调用 `git.stage`（或组件现用的方法）并在之后调用 `requestGitRefresh`；没有图标字形。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现；删 `components.css` 里 `.git-*` 旧规则。
- [ ] **Step 4:** `npm test` 全过；走查截图。
- [ ] **Step 5:** 提交 `feat(git): 源代码管理面板重排提交区，去字形，操作后立即刷新文件树标记`。

### Task 6: 其余可达组件去字形

**Files:**
- Modify: `TaskRunner.tsx`、`ThemeManager.tsx`、`KeybindingManager.tsx`、`ComposerPanel.tsx`、`PerformancePanel.tsx`、`ErrorBoundary.tsx`、`InlineEditWidget.tsx`、`AIPanel/DiffPreview.tsx`、`AIPanel/MultiFileChanges.tsx`、`AIPanel/hooks/useChatEngine.ts`（提示文字里的 📊 ⚠）、`services/startupOptimizer.ts`（日志里的 ✅ ⚠）
- Modify: `src/test/unit/styles/css-helpers.ts`（键帽白名单加 `↵`）、`src/test/unit/styles/ratchets.test.ts`

**Interfaces:**
- 组件里的字形换成 `McIcons`；纯文本场景（日志、发给模型或写进对话的提示）直接去掉字形、保留文字。
- `ratchets.test.ts` 的 `ICON_GLYPH_BASELINE` 改为 0。

- [ ] **Step 1:** 先把基线改成 0，运行 `ratchets.test.ts`，期望失败并列出剩余文件（即上面这些）。
- [ ] **Step 2:** 逐个替换。
- [ ] **Step 3:** `npm test` 全过。
- [ ] **Step 4:** 提交 `chore(ui): 可达源码里的图标字形清零`。

### Task 7: Monaco 浮层配色改由主题提供

**Files:**
- Modify: `src/renderer/services/monacoObsidianTheme.ts`、`src/renderer/services/monacoTheme.ts`、`src/renderer/styles/editor.css`
- Test: `src/test/unit/services/monacoObsidianTheme.test.ts`、`monacoTheme.test.ts`（增改）

**Interfaces:**
- `OBSIDIAN_MONACO_THEME.colors` 补齐浮层用的键（值取自 tokens）：`editorWidget.background` / `editorWidget.border`、`editorSuggestWidget.background` / `.border` / `.selectedBackground` / `.highlightForeground`、`editorHoverWidget.background` / `.border`、`input.background` / `input.border` / `inputOption.activeBackground`、`list.hoverBackground` / `list.activeSelectionBackground`、`menu.background` / `menu.selectionBackground` / `menu.border`、`peekView*`、`quickInput.background`、`focusBorder`、`scrollbarSlider.*`、`editorBracketMatch.*`、`diffEditor.insertedTextBackground` / `removedTextBackground`。
- `buildMonacoTheme(read)` 为其他主题从 `--mc-*` 推导同一组键。
- `editor.css`：删掉靠 `!important` 压浮层颜色的规则；只保留结构性的少量规则（圆角、阴影、字号），不带 `!important`。

- [ ] **Step 1: 写失败的测试**：`OBSIDIAN_MONACO_THEME.colors` 含上面列出的每个键，且 `editorWidget.background`、`editorSuggestWidget.background`、`menu.background` 等于 `--mc-bg-overlay` 的值；`buildMonacoTheme` 在浅色主题的变量下给出的 `editorSuggestWidget.background` 是浅色；`editor.css` 的 `!important` 数量不超过 10（写进 `ratchets` 风格的断言）。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** `npm test` 全过；构建后走查：在编辑器里触发补全、悬停、查找（`Mod+F`）、右键菜单、命令面板（F1），各截一张；探针读每个浮层的计算底色等于 `--mc-bg-overlay`；切到 `github-light` 再各截一张，浮层底色为浅色。
- [ ] **Step 5:** 提交 `refactor(editor): Monaco 浮层配色改由主题提供，删掉强压颜色的覆盖规则`。

### Task 8: 系统菜单中文化与零散文案

**Files:**
- Modify: `src/main/index.ts`（只改菜单的 `label` 文字，不动 `role`、`accelerator`、`click`）、编辑区的外部修改冲突提示条所在组件（渲染进程）
- Test: 现有的主进程菜单测试若存在则更新；否则新建 `src/test/unit/main/menu-labels.test.ts`（把菜单模板的构造抽成可导入的纯函数 `buildMenuTemplate`，断言标签）

**Interfaces:**
- 顶层菜单：文件、编辑、选择、视图、转到、运行、终端、帮助（以现有顶层项为准逐一翻译）；主题子菜单里的 “MindCode Dark” 改为 “MindCode Obsidian”。
- 冲突提示条：文案中文，颜色用 `--mc-warning-bg` + 1px 细边，按钮 `.mc-button`。
- macOS 全屏时（`window` 没有红绿灯）标题栏左侧不留 72px：预加载已有的窗口状态接口能判断全屏就用它；判断不了就保持现状并记入台账。

- [ ] **Step 1: 写失败的测试**：菜单模板里所有 `label` 不含 ASCII 字母组成的英文单词（专有名词白名单：MindCode、Obsidian、Git、AI、DevTools 等）；角色与加速键集合与改动前一致（先把现状快照进测试）。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** `npm test` 全过；`npx tsc -p tsconfig.main.json --noEmit` 无输出。
- [ ] **Step 5:** 提交 `feat(menu): 系统菜单中文化，默认主题名改为 MindCode Obsidian`。

### Task 9: 删除最后两层全局覆盖

**Files:**
- Delete: `src/renderer/styles/cursor-premium.css`、`src/renderer/styles/theme-sync.css`
- Modify: `src/renderer/styles/main.css`（去掉两个 `@import`）、`micro-interactions.css`、`components.css`、`DiffEditorPanel.css`、`legacy-bridge.css`、`src/test/unit/styles/*.test.ts`

**Interfaces:**
- 删除前先分类：两份文件里的每条规则，按“选择器在渲染路径上是否还有对应元素”分成三堆——没有对应元素的直接删；有对应元素且该元素已有组件样式的删；有对应元素但组件样式缺这部分的，把需要的声明（不带 `!important`、颜色用变量）搬进该组件的样式表。
- `select` 的强制规则改成 `controls.css` 里零优先级的默认外观（与文本输入同一套）。
- `components.css`、`DiffEditorPanel.css`、`micro-interactions.css`、`main.css` 的颜色字面量清零（`map-legacy-vars.mjs` + 手工）。
- 映射 `legacy-bridge.css` 再清一遍没人引用的旧名。
- `ratchets.test.ts` 的 `IMPORTANT_BASELINE` 下调到实测值（目标 ≤ 20，全部有注释说明为什么需要）。

- [ ] **Step 1:** 跑一次完整走查存为 `phase5-before-delete`。
- [ ] **Step 2:** 加守卫测试：`cursor-premium.css`、`theme-sync.css` 不存在；可达样式表里除 `tokens.css` / `legacy-bridge.css`（定义处）、文件类型色与语法色之外没有颜色字面量。运行，期望失败。
- [ ] **Step 3:** 按上面的分类处理并删除文件。
- [ ] **Step 4:** `npm test` 全过；构建后再跑一次完整走查 `phase5-after-delete`，与 Step 1 逐张做像素对比；任何差异逐个解释（预期的只有：`select` 的圆角、此前被强压的悬停色）。
- [ ] **Step 5:** 提交 `refactor(styles): 删除 cursor-premium.css 与 theme-sync.css，全局样式不再用 !important 压组件`。

### Task 10: 最终验收

**Files:**
- Modify: `.superpowers/lab/walk.js`（不入库；同步到证据目录）、`src/test/unit/styles/ratchets.test.ts`、`docs/audits/evidence-2026-12-22-ui/` 下新增对比图

- [ ] **Step 1:** 走查脚本补齐规格第九节的三种状态 × 五种尺寸（1920×1080、1440×900、1280×800、1024×768、800×600）：欢迎页、打开仓库（多标签 + 终端 + 状态栏）、AI 对话（空状态、流式、`@` 引用、代码块、写文件差异）；每张记录横向溢出与编辑器宽度；五个侧栏面板各一张；Windows 模拟（标题栏窗口按钮、`Ctrl+` 键帽）；浅色与高对比主题各一轮关键截图。
- [ ] **Step 2:** `npm run lint`、`npm test`、`npm run build`、三份 `tsc --noEmit`，然后 `APP_ROOT="$PWD" bash .superpowers/lab/go.sh walk final`。期望：无失败步骤；每个尺寸无横向溢出、编辑器 ≥ 380；规格“细节终检清单”五项逐项有探针或截图为证（0 个 Emoji 图标；不同时出现红绿灯与 Windows 三键；四区底色阶梯；辅助文字对比度 ≥ 4.5:1——用 `tokens.test.ts`；窄窗口不崩）。
- [ ] **Step 3:** 用 `before/` 与 `final/` 的同名截图拼出改造前后对比图（欢迎页、仓库视图、AI 对话、终端、五个侧栏、命令面板、800 宽），存到证据目录 `compare/`。逐张看，发现问题当场修。
- [ ] **Step 4:** 提交 `chore(ui): 第五阶段验收——棘轮基线归零，补齐全量走查`。
- [ ] **Step 5:** 派整分支的独立审查（范围 `f98ad66..HEAD`，让它把报告写到 scratchpad 的文件里）；处理结果；写台账的 `Final:` 行；按 superpowers:finishing-a-development-branch 收尾（只在本机，不推送、不合并）。
