# 界面重构第一阶段：样式变量统一 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `src/renderer/styles/tokens.css` 成为 `--mc-*` 的唯一来源、`legacy-bridge.css` 成为旧变量名的唯一定义处，默认外观整体变为 Obsidian 配色，其余 63 套主题仍可切换，且切回默认主题时不残留内联变量。

**Architecture:** 新变量写进 `tokens.css`；所有仍被引用的旧变量名收拢到 `legacy-bridge.css`，颜色类指向 `--mc-*`，非颜色类保留当前实际生效的值；删除只含变量的旧文件和从未加载的文件。主题运行时由 `applyTheme()` 统一写入 / 清除内联变量。本阶段不重建任何区域的 DOM 和布局——那是第二到四阶段的事；覆盖层 `cursor-premium.css`、`theme-sync.css` 里的**规则**本阶段保留，只搬走其中的变量定义。

**Tech Stack:** CSS 自定义属性、React 18、Vite 5、Vitest（jsdom）、Monaco 0.52、Electron 30.5.1。

**Spec:** `docs/superpowers/specs/2026-12-22-ui-obsidian-design.md`（第 6.1、6.2、11、12 节）；数值见 `docs/superpowers/specs/2026-12-22-ui-obsidian-brief.md` 第四节。

## Global Constraints

- 不新增依赖，不改 `package.json`。
- 不新增 `!important`；总数只降不升。
- `npm run lint` 0 错误，警告数不超过 517（上限 555 不得调整）；新函数写返回类型。
- 不改 `data-testid`；不改冒烟脚本依赖的类名（设计文档第 3 节末尾的清单）。
- 提交只在本机，信息格式 `类型(范围): 说明`（中文）；每个任务一次提交。
- 命令前加 `export PATH=/opt/homebrew/opt/node@20/bin:$PATH`。
- 只在本 worktree 里改代码。主目录（另一个会话在用）只允许写 `docs/audits/evidence-2026-12-22-ui/`（下称 `$EV`，绝对路径 `/Users/mac/Desktop/Code/Claude code vibe coding/MindCode-IDE/docs/audits/evidence-2026-12-22-ui`）。
- 两个文字色按批复：`--mc-text-secondary: #A6ADBC`、`--mc-text-muted: #858D9F`；其余变量值与规格第四节逐字一致。
- 测试不发真实请求、不监听端口。

## Review Focus

1. 连续切换主题（深色 → 浅色 → 默认 → 另一套深色）后 `<html>` 上残留上一套主题的内联变量 —— 期望每次切换只留下当前主题写入的变量，切回默认时一个都不剩。（Task 4 测试）
2. 设置里保存的主题 id 已不存在 —— 期望保持当前外观、不抛错、不留下半套变量。（Task 4 测试）
3. 某个旧变量没有兜底值、又没进映射 —— 期望被守卫测试拦下，而不是在界面上渲染成透明或黑色。（Task 3 测试）
4. 浅色主题下，映射里为深色写死的字面量（白色半透明的悬停底、边框）叠在浅底上看不清 —— 期望浅色主题的悬停、边框来自按明暗类型推导的变量。（Task 4 测试 + Task 5 截图）
5. JS 加载前的首屏底色与加载后不一致造成闪色 —— 期望 `index.html` 的内联底色等于 `--mc-bg-app`。（Task 5 测试）

---

### Task 1: 走查脚本修到能打开文件，并在未改动的构建上补拍基准

**Files:**
- Create: `$EV/lab/walk.js`（场景脚本）、`$EV/lab/names.mjs`（列出可达文件里用到的旧变量名）
- Modify: `$EV/lab/go.sh`（输出目录可由第二个参数指定）
- 不改仓库内任何文件，本任务不提交。

**Interfaces:**
- Produces: `bash "$EV/lab/go.sh" walk <label>` —— 在 `APP_ROOT`（本 worktree）已有的 `dist/` 上跑，把结果写到 `$EV/<label>/`：截图、`probe.json`、`legacy-computed.json`、`result.txt`。后续每个任务和阶段都用它。
- `probe.json` 的形状：`{ sizes: { "<宽>x<高>": { overflowX: boolean, editorWidth: number, sidebarWidth: number|null, aiWidth: number|null } }, regions: { "<选择器>": { bg: string, height: number, width: number } }, monaco: { background: string, containerBackground: string }, consoleErrors: string[] }`。
- `legacy-computed.json`：`{ "<变量名>": "<getComputedStyle(documentElement) 的值>" }`，变量名来自 `names.mjs`。

- [ ] **Step 1:** `npm run build`，确认 `dist/main/main/index.js` 与 `dist/renderer/index.html` 生成。
- [ ] **Step 2:** 写 `walk.js`。与 `b00.js` 的差别：点击 `tree-node-src` 后**等待** `[data-testid="tree-node-index.ts"]` 出现（最多 5 秒）再点；依次打开 `src/index.ts`、`README.md`、`src/utils/greet.ts`，最后激活 `index.ts`（得到 1 个激活标签 + 2 个非激活标签）；尺寸循环 `1920×1080、1440×900、1280×800、1024×768、800×600`；每个步骤包在 `safe()` 里，失败写 `STEP FAILED`。AI 面板的打开方式：优先点 `[data-testid="titlebar-toggle-ai"]`，不存在时退回 `.chat-fab`（第二阶段起前者才存在）。
- [ ] **Step 3:** 写 `names.mjs`（由 `census.mjs` 精简而来：输出可达文件里 `var(--x)` 用到的、不以 `--mc-` 和 `--vscode-` 开头的变量名数组）。`walk.js` 在默认主题、1440×900 下读取这些变量的计算值写入 `legacy-computed.json`。
- [ ] **Step 4:** 运行 `APP_ROOT="$PWD" bash "$EV/lab/go.sh" walk before`。
  期望：`result.txt` 里没有 `STEP FAILED`；`probe.json` 的 `monaco.background` 非空；`$EV/before/` 下有带代码的截图（至少 `02-repo-1920.png`、`02-repo-1440.png`）。
- [ ] **Step 5:** 打开 `02-repo-1440.png` 目视确认编辑器里有代码、有三个标签。

---

### Task 2: 新的 `tokens.css`，并让 `--mc-*` 在全仓只有这一种含义

**Files:**
- Create: `src/test/unit/styles/css-helpers.ts`、`src/test/unit/styles/tokens.test.ts`、`src/renderer/styles/legacy-bridge.css`
- Modify: `src/renderer/styles/tokens.css`（整体替换）、`src/renderer/main.tsx`（导入顺序）、`src/renderer/App.tsx`（去掉 `mindcode-tokens.css` 的导入）、`src/renderer/components/TitleBar.css`、`src/renderer/components/AIPanel/AIPanel.css`、`src/renderer/components/AIPanel/UnifiedChatView.css`、`src/renderer/components/AIPanel/AssistantMessage.css`、`src/renderer/styles/main.css`（各自的旧 `--mc-*` 引用）
- Delete: `src/renderer/styles/mindcode-tokens.css`

**Interfaces:**
- Produces（`css-helpers.ts`，供本阶段所有样式测试使用）：
  - `readText(relPath: string): string` —— 相对仓库根读取文件。
  - `rootVars(css: string): Record<string, string>` —— 取所有选择器为 `:root` 的块里的自定义属性（后写的覆盖先写的），值去首尾空白。
  - `contrast(fgHex: string, bgHex: string): number` —— WCAG 对比度。
  - `reachableFiles(): string[]` —— 从 `src/renderer/main.tsx` 沿 `import` / `import()` / `@import` 可达的 `src/` 下文件（相对路径、别名按 `vite.config.ts`）。
  - `stripComments(css: string): string`。
- Produces（`tokens.css`）：规格第四节的全部变量，外加下列补充变量（后续阶段直接使用）：

  | 变量 | 值 | 用途 |
  |---|---|---|
  | `--mc-bg-input` | `#14171F` | 标题栏搜索框、各处输入框 |
  | `--mc-bg-pressed` | `rgba(255, 255, 255, 0.06)` | 选中按钮的中性底 |
  | `--mc-bg-scrim` | `rgba(0, 0, 0, 0.5)` | 弹层后的遮罩 |
  | `--mc-text-prose` | `#D4D8E4` | AI 回复正文 |
  | `--mc-editor-line-number` | `#4B5263` | 行号 |
  | `--mc-border-faint` | `rgba(255, 255, 255, 0.045)` | 面包屑底边、缩进引导线 |
  | `--mc-space-0-5` / `--mc-space-1-5` / `--mc-space-5` / `--mc-space-8` | `2px` / `6px` / `20px` / `32px` | 中间档间距 |

- [ ] **Step 1: 写失败的测试** `tokens.test.ts`：
  - `it("规格第四节的变量逐字一致")`：断言 `rootVars(tokens.css)` 中下列键的值（比较时忽略大小写与空白）——`--mc-bg-app #0B0C0E`、`--mc-bg-sidebar #0F1115`、`--mc-bg-editor #13151A`、`--mc-bg-composer #161922`、`--mc-bg-elevated #181B22`、`--mc-bg-overlay #1D2029`、`--mc-bg-hover rgba(255,255,255,0.045)`、`--mc-bg-active rgba(124,134,255,0.13)`、`--mc-bg-selection rgba(124,134,255,0.22)`、`--mc-text-primary #ECEEF4`、`--mc-text-secondary #A6ADBC`、`--mc-text-muted #858D9F`、`--mc-border-subtle rgba(255,255,255,0.06)`、`--mc-border-default rgba(255,255,255,0.09)`、`--mc-border-strong rgba(255,255,255,0.14)`、`--mc-border-focus rgba(124,134,255,0.48)`、`--mc-accent #7C86FF`、`--mc-accent-hover #8E97FF`、`--mc-accent-subtle rgba(124,134,255,0.14)`、`--mc-text-on-accent #0B0C0E`、`--mc-success #3FB950`、`--mc-warning #D29922`、`--mc-danger #F85149`、`--mc-fs-xs 11px`、`--mc-fs-sm 12px`、`--mc-fs-base 12.75px`、`--mc-fs-code 13px`、`--mc-fs-md 14px`、`--mc-fs-lg 20px`、`--mc-space-1 4px`、`--mc-space-2 8px`、`--mc-space-3 12px`、`--mc-space-4 16px`、`--mc-space-6 24px`、`--mc-radius-sm 4px`、`--mc-radius-md 6px`、`--mc-radius-lg 8px`、`--mc-radius-xl 10px`、`--mc-duration-fast 120ms`、`--mc-duration-normal 180ms`、`--mc-titlebar-height 36px`、`--mc-activitybar-width 44px`、`--mc-explorer-width 228px`、`--mc-aipanel-width 368px`、`--mc-editor-min-width 380px`、`--mc-tabbar-height 34px`、`--mc-breadcrumb-height 28px`、`--mc-statusbar-height 24px`。
  - `it("三级文字在所有底色上不低于 4.5:1")`：前景 `--mc-text-primary / -secondary / -muted` × 背景 `--mc-bg-app / -sidebar / -editor / -input / -composer / -elevated / -overlay`，`contrast() >= 4.5`。
  - `it("三级文字之间保持梯度")`：在 `--mc-bg-editor` 上 primary > secondary > muted，且相邻两级之比 ≥ 1.3。
  - `it("包含减少动态效果的媒体查询")`：`tokens.css` 含 `prefers-reduced-motion: reduce`。
  - `it("--mc-* 只在 tokens.css 里定义")`：对 `reachableFiles()` 中除 `tokens.css` 外的每个 `.css`，去注释后不匹配 `/(^|[;{\s])--mc-[\w-]+\s*:/`。
  - `it("引用的 --mc-* 都已定义")`：`reachableFiles()` 里所有 `var(--mc-…)` 的名字都在 `rootVars(tokens.css)` 中。
- [ ] **Step 2:** `npx vitest run src/test/unit/styles/tokens.test.ts`，期望失败（值不符、`mindcode-tokens.css` 里有 `--mc-*` 定义）。
- [ ] **Step 3:** 新建 `legacy-bridge.css`，把现在 `tokens.css` 的 48 个定义和 `global.css` 里 `:root` 的 15 个别名**原样**搬进去（本任务不改它们的值）；从 `global.css` 删掉那个 `:root` 块。
- [ ] **Step 4:** 整体替换 `tokens.css`：规格第四节（两个文字色按批复）+ 上表的补充变量 + 规格的 `prefers-reduced-motion` 块。
- [ ] **Step 5:** `main.tsx` 的导入顺序改为：`./styles/tokens.css` → `./App` → `./styles/legacy-bridge.css` → `./styles/global.css`。（映射暂时排在后面，是为了保持这些旧名目前“后加载者胜出”的结果；Task 3 收敛完重复定义后再挪到 `tokens.css` 之后。）
- [ ] **Step 6:** 按下表改写 5 个文件里的旧 `--mc-*` 引用，然后删除 `mindcode-tokens.css` 及其导入。表里没出现的名字（`--mc-text-primary`、`--mc-text-secondary`、`--mc-text-muted`、`--mc-bg-elevated`、`--mc-border-subtle`、`--mc-border-strong`、`--mc-border-focus`、`--mc-accent`、`--mc-accent-hover`、`--mc-radius-sm/md/lg`、`--mc-font-sans/mono`、`--mc-ease`、`--mc-warning`）角色不变，原样保留。

  | 旧引用 | 改为 |
  |---|---|
  | `--mc-bg-base`（`TitleBar.css`、`main.css`） | `--mc-bg-app` |
  | `--mc-bg-base`（AI 面板三个文件） | `--mc-bg-sidebar` |
  | `--mc-bg-surface`（`TitleBar.css`） | `--mc-bg-app` |
  | `--mc-bg-surface`、`--mc-bg-tertiary`（AI 面板三个文件） | `--mc-bg-elevated` |
  | `--mc-bg-wash` | `--mc-bg-hover` |
  | `--mc-bg-overlay` | `--mc-bg-scrim` |
  | `--mc-border` | `--mc-border-default` |
  | `--mc-accent-ai`、`--mc-accent-user` | `--mc-accent` |
  | `--mc-accent-muted`、`--mc-info-bg` | `--mc-accent-subtle` |
  | `--mc-error` / `--mc-error-bg` | `--mc-danger` / `--mc-danger-bg` |
  | `--mc-text-tertiary` | `--mc-text-muted` |
  | `--mc-text-xs` / `--mc-text-sm` / `--mc-text-base` | `--mc-fs-xs` / `--mc-fs-sm` / `--mc-fs-base` |
  | `--mc-fw-medium` / `--mc-fw-bold` | 字面量 `500` / `600` |
  | `--mc-lh-relaxed` | 字面量 `1.65` |
  | `--mc-dur-micro`、`--mc-dur-fast` | `--mc-duration-fast` |
  | `--mc-control-h-sm` | 字面量 `24px` |
  | `--mc-shadow-lg`、`--mc-shadow-menu` | `--mc-shadow-overlay` |
  | `--mc-titlebar-h` | `--mc-titlebar-height` |
  | 旧 `--mc-space-3`（6px） | `--mc-space-1-5` |
  | 旧 `--mc-space-4`（8px） | `--mc-space-2` |
  | 旧 `--mc-space-6`（12px） | `--mc-space-3` |
  | 旧 `--mc-space-8`（16px） | `--mc-space-4` |

- [ ] **Step 7:** `npx vitest run src/test/unit/styles/tokens.test.ts` 通过；`npm test` 全过。
- [ ] **Step 8:** 提交 `refactor(styles): tokens.css 改为 Obsidian 变量，--mc-* 全仓只剩一种含义`。

---

### Task 3: `legacy-bridge.css` 成为旧变量名的唯一定义处

**Files:**
- Create: `src/test/unit/styles/variables.test.ts`
- Modify: `src/renderer/styles/legacy-bridge.css`、`src/renderer/main.tsx`（映射挪到 `tokens.css` 之后）、`src/renderer/styles/main.css`、`cursor-premium.css`、`theme-sync.css`（只删其中的变量定义块，规则不动）、`animations.css`（接收 `cursor-theme.css` 里仍在用的 9 个 `@keyframes cursor-*`）、`global.css`、`src/renderer/App.tsx` 与 `UnifiedChatView.tsx`（去掉被删文件的导入）
- Delete: `design-tokens.css`、`chat-tokens.css`、`cursor-theme.css`，以及从未加载的 `vscode-theme.css`、`design-system-v2.css`、`variables.css`、`variable-aliases.css`、`base.css`、`index.css`

**Interfaces:**
- Consumes: Task 2 的 `css-helpers.ts`；Task 1 的 `$EV/before/legacy-computed.json`（非颜色变量“当前实际生效的值”的依据）。
- Produces: `legacy-bridge.css` —— 单个 `:root` 块，分“指向 `--mc-*` 的颜色”“保留现值的非颜色”“暂留字面量、待所在区域重建时处理”三段。

映射规则（表中未列出的名字按同一规则类推；拿不准角色的放进第三段保留基准值）：

| 旧名（含各家族里同后缀的名字） | 映射到 |
|---|---|
| `*-text-primary`、`--text-normal` | `var(--mc-text-primary)` |
| `*-text-secondary` | `var(--mc-text-secondary)` |
| `*-text-tertiary`、`*-text-muted`、`*-text-disabled`、`--text-faint` | `var(--mc-text-muted)` |
| `--color-bg-base`、`--bg-app`、`--bg-base`、`--bg-primary`、`--bg-0`、`--background-primary` | `var(--mc-bg-editor)` |
| `--color-bg-surface`、`--color-bg-secondary`、`--bg-sidebar`、`--bg-secondary`、`--bg-1`、`--background-secondary` | `var(--mc-bg-sidebar)` |
| `--color-bg-elevated`、`--color-bg-tertiary`、`--bg-surface`、`--bg-2`、`--bg-3`、`--background-tertiary` | `var(--mc-bg-elevated)` |
| `--color-bg-input` | `var(--mc-bg-input)` |
| `*-bg-hover`、`--bg-highlight`、`--background-hover` | `var(--mc-bg-hover)` |
| `--color-bg-active` | `var(--mc-bg-pressed)` |
| `--color-bg-selected`、`--bg-selected`、`--bg-active` | `var(--mc-bg-active)` |
| 旧值是半透明黑的 `*-overlay` | `var(--mc-bg-scrim)` |
| 旧值是实色浮层的 `*-overlay`、`*-popover`、`*-dropdown` | `var(--mc-bg-overlay)` |
| `*-border`、`*-border-default`、`--border-color` | `var(--mc-border-default)` |
| `*-border-subtle` / `*-border-strong` | `var(--mc-border-subtle)` / `var(--mc-border-strong)` |
| `*-border-focus`、`--border-active` | `var(--mc-border-focus)` |
| `*-accent-primary`、`*-accent-secondary`、`*-accent-blue`、`*-accent-ai`、`--accent`、`--accent-color`、`--chat-accent` | `var(--mc-accent)` |
| `*-accent-hover` / `*-accent-subtle`、`*-accent-muted` | `var(--mc-accent-hover)` / `var(--mc-accent-subtle)` |
| `*-error`、`--error` / `*-error-bg` | `var(--mc-danger)` / `var(--mc-danger-bg)` |
| `*-success`、`--success` / `*-success-bg` | `var(--mc-success)` / `var(--mc-success-bg)` |
| `*-warning`、`*-warn`、`--warning` / `*-warning-bg`、`*-warn-bg` | `var(--mc-warning)` / `var(--mc-warning-bg)` |
| `*-info` | `var(--mc-accent)` |
| `--gradient-*` | `linear-gradient(var(--mc-accent), var(--mc-accent))`（规格禁止蓝紫渐变；写成渐变函数是因为它在 `background` 和 `background-image` 里都合法） |
| `--shadow-glow-*` | `none` |
| `--shadow-focus` | `var(--mc-focus-ring)` |
| 字体族：`--font-sans`、`--font-family-ui`、`--font-family` / `--font-mono`、`--font-family-code`、`--font-family-mono` | `var(--mc-font-sans)` / `var(--mc-font-mono)` |
| 间距、圆角、字号、字重、行高、字距、时长、缓动、层级、尺寸、其余阴影 | `legacy-computed.json` 里的基准值，写成字面量 |
| 现在没有任何定义的名字（`--space-3-5`、`--easing-default`、`--easing-out`、`--easing-bounce`、`--z-contextmenu`、`--color-scrollbar`、`--color-scrollbar-hover` 等） | 按上面的规则补上定义；间距取名字所示的值（`--space-3-5: 14px`），缓动取 `var(--mc-ease)`，`--z-contextmenu` 取与现有菜单类层级相同的值，滚动条取 `rgba(255,255,255,0.1)` / `rgba(255,255,255,0.18)` |

- [ ] **Step 1: 写失败的测试** `variables.test.ts`：
  - `it("全局作用域的变量只在 tokens.css 和 legacy-bridge.css 里定义")`：对 `reachableFiles()` 里其余每个 `.css`，去注释后，选择器**整体**是 `:root`、`html`、`body` 或单独的 `[data-theme…]`（含它们的逗号组合）的块里不含自定义属性定义，`@media` 内同样检查；形如 `[data-theme-type="light"] .some-component` 的组件级覆盖不算。
  - `it("没有兜底值的 var() 都有定义")`：收集 `reachableFiles()`（`.css`、`.tsx`、`.ts`）里形如 `var(--x)`（无逗号兜底）的名字；每个名字必须出现在 `tokens.css` 或 `legacy-bridge.css` 的 `:root` 里，或在**同一文件**内有定义，或属于运行时名单。运行时名单 = `getVSCodeTokens()` 用任意参数调用后返回的键 + `themes.ts` 里 `createDesignTokens()` 返回的键。
  - `it("legacy-bridge.css 不定义 --mc-*，也不重复定义同一个名字")`。
  - `it("从未加载的旧样式文件已删除")`：上面“Delete”列出的 9 个文件不存在。
- [ ] **Step 2:** 运行，期望四条都失败。
- [ ] **Step 3:** 按映射规则写满 `legacy-bridge.css`（名字清单用 `node "$EV/lab/names.mjs" "$PWD"` 取），并从 `main.css`、`cursor-premium.css`、`theme-sync.css` 删掉变量定义块；`design-tokens.css` 里 `prefers-contrast: high` 的块改写进 `tokens.css`，作用在 `--mc-border-subtle`、`--mc-border-default` 上（值 `rgba(255,255,255,0.12)`、`rgba(255,255,255,0.2)`）。
- [ ] **Step 4:** 把 `cursor-theme.css` 里 9 个仍被引用的 `@keyframes cursor-*` 搬进 `animations.css`；它的滚动条规则不搬（`global.css` 已有一套）。删除“Delete”列出的全部文件及其导入 / `@import`。
- [ ] **Step 5:** `main.tsx` 导入顺序改为最终形态：`tokens.css` → `legacy-bridge.css` → `global.css` → `./App`。
- [ ] **Step 6:** `npx vitest run src/test/unit/styles` 通过；`npm test` 全过；`npm run build` 通过。
- [ ] **Step 7: 真实构建核对。** 运行 `APP_ROOT="$PWD" bash "$EV/lab/go.sh" walk phase1-t3`，然后比较 `$EV/before/legacy-computed.json` 与 `$EV/phase1-t3/legacy-computed.json`：**非颜色**变量（值不以 `#`、`rgb`、`hsl`、`linear-gradient` 开头，且不是字体族）的值必须逐个相同；有差异就改映射里的字面量直到相同。
- [ ] **Step 8:** 提交 `refactor(styles): 旧变量名收拢到 legacy-bridge.css，删除重复与未加载的样式层`。

---

### Task 4: 主题运行时——推导 `--mc-*`，切回默认时清干净

**Files:**
- Create: `src/test/unit/utils/themes.test.ts`、`src/renderer/services/monacoObsidianTheme.ts`
- Modify: `src/renderer/utils/themes.ts`、`src/renderer/components/CodeEditor.tsx`

**Interfaces:**
- Produces（`themes.ts`）：
  - `export const MC_THEME_KEYS: readonly string[]` —— 主题会覆盖的颜色变量：`--mc-bg-app`、`--mc-bg-sidebar`、`--mc-bg-editor`、`--mc-bg-composer`、`--mc-bg-elevated`、`--mc-bg-overlay`、`--mc-bg-input`、`--mc-bg-hover`、`--mc-bg-pressed`、`--mc-bg-active`、`--mc-bg-selection`、`--mc-text-primary`、`--mc-text-secondary`、`--mc-text-muted`、`--mc-text-prose`、`--mc-editor-line-number`、`--mc-border-faint`、`--mc-border-subtle`、`--mc-border-default`、`--mc-border-strong`、`--mc-border-focus`、`--mc-accent`、`--mc-accent-hover`、`--mc-accent-subtle`、`--mc-text-on-accent`。
  - `export function createMcTokens(designTokens: Record<string, string>, type: ThemeType): Record<string, string>` —— 键恰好是 `MC_THEME_KEYS`。推导：

    | 变量 | 来源 |
    |---|---|
    | `--mc-bg-editor` | `designTokens["--color-bg-base"]` |
    | `--mc-bg-app`、`--mc-bg-sidebar` | `--color-bg-surface` |
    | `--mc-bg-composer`、`--mc-bg-elevated`、`--mc-bg-overlay`、`--mc-bg-input` | `--color-bg-elevated` |
    | `--mc-bg-hover` / `--mc-bg-pressed` | 浅色 `rgba(0,0,0,0.045)` / `rgba(0,0,0,0.06)`；否则 `rgba(255,255,255,0.045)` / `rgba(255,255,255,0.06)` |
    | `--mc-bg-active` / `--mc-bg-selection` / `--mc-accent-subtle` / `--mc-border-focus` | `color-mix(in srgb, <强调色> 13% / 22% / 14% / 48%, transparent)` |
    | `--mc-text-primary`、`--mc-text-prose` | `--color-text-primary` |
    | `--mc-text-secondary` | `--color-text-secondary` |
    | `--mc-text-muted`、`--mc-editor-line-number` | `--color-text-tertiary` |
    | `--mc-border-faint` / `-subtle` / `-default` / `-strong` | 浅色用黑、否则用白，透明度 `0.045 / 0.06 / 0.09 / 0.14` |
    | `--mc-accent` | `--color-accent-primary` |
    | `--mc-accent-hover` | 浅色 `color-mix(in srgb, <强调色> 85%, black)`，否则 `color-mix(in srgb, <强调色> 85%, white)` |
    | `--mc-text-on-accent` | 强调色是 `#rrggbb` 且相对亮度 > 0.4 时 `#0B0C0E`，否则 `#FFFFFF` |

  - `applyTheme(themeId: string): void` 行为改为：先移除上一次调用写入的全部内联自定义属性；`themeId === defaultThemeId` 时不写任何内联变量；其他主题写入 `uiTokens`、`designTokens`、`createMcTokens(...)`；未知 id 时不做任何改动（保持现有的 `console.warn`）。`data-theme`、`data-theme-type`、`theme-changed` 事件、过渡类保持不变。
  - 默认主题条目：`id` 仍是 `"mindcode-dark"`，`name` 改为 `"MindCode Obsidian"`，`uiTokens` 与 `designTokens` 为空对象。
- Produces（`monacoObsidianTheme.ts`，不导入 `monaco-editor`）：`export const OBSIDIAN_MONACO_THEME: { base: "vs-dark"; inherit: true; rules: { token: string; foreground: string; fontStyle?: string }[]; colors: Record<string, string> }` —— 由 `CodeEditor.tsx` 现有的 `"mindcode-dark"` 定义原样搬出，只把取值为 `#07070a` 的颜色项改成 `#13151A`。行号、选区、当前行等按规格 E.3 的精调留到第三阶段。
- `CodeEditor.tsx`：用 `OBSIDIAN_MONACO_THEME` 注册 `"mindcode-dark"`；`theme-changed` 处理里，`themeId === "mindcode-dark"` 时直接 `setTheme("mindcode-dark")`，其他主题沿用现有的动态定义，但 `editor.background` 改读 `--mc-bg-editor`。

- [ ] **Step 1: 写失败的测试** `themes.test.ts`（jsdom；`vi.mock("monaco-editor", ...)` 给一个带 `editor.setTheme` 空实现的替身）：
  - `it("默认主题不写任何内联变量")`：`applyTheme("mindcode-dark")` 后，`document.documentElement.style` 里没有以 `--` 开头的属性。
  - `it("切回默认主题时清掉上一套主题的变量")`：`applyTheme("dracula")` → `applyTheme("mindcode-dark")`，同上断言。
  - `it("连续切换只留下当前主题的变量")`：`dracula` → `github-light` → `nord`；`style.getPropertyValue("--mc-bg-editor")` 等于 `nord` 的 `designTokens["--color-bg-base"]`；属性集合等于 `nord` 的 `uiTokens`、`designTokens`、`MC_THEME_KEYS` 三者键的并集。
  - `it("未知主题 id 不改动现状")`：先 `applyTheme("dracula")`，记下 `style.cssText`，再 `applyTheme("no-such-theme")`，`cssText` 不变。
  - `it("每套主题都能推导出完整的 --mc-* 颜色")`：对 `themes` 里除默认外的每一项，`Object.keys(createMcTokens(t.designTokens, t.type)).sort()` 等于 `[...MC_THEME_KEYS].sort()`，且每个值非空。
  - `it("浅色主题的悬停底和边框用黑色半透明")`：`createMcTokens(githubLight.designTokens, "light")["--mc-bg-hover"] === "rgba(0,0,0,0.045)"`（忽略空白），`--mc-border-default` 以 `rgba(0` 开头。
  - `it("MC_THEME_KEYS 里的名字都是 tokens.css 定义的")`。
  - `it("默认主题显示名是 MindCode Obsidian，id 不变")`。
  - `it("Monaco 默认主题底色等于 --mc-bg-editor")`：`OBSIDIAN_MONACO_THEME.colors["editor.background"]` 与 `rootVars(tokens.css)["--mc-bg-editor"]` 忽略大小写相等。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现 `MC_THEME_KEYS`、`createMcTokens`、新的 `applyTheme`（用模块级的 `Set<string>` 记住上次写入的键）、默认主题条目。
- [ ] **Step 4:** 新建 `monacoObsidianTheme.ts` 并改 `CodeEditor.tsx`。
- [ ] **Step 5:** `npx vitest run src/test/unit/utils/themes.test.ts src/test/unit/components/CodeEditor.test.tsx` 通过；`npm test` 全过。
- [ ] **Step 6:** 提交 `feat(theme): 主题运行时推导 --mc-* 变量，切回默认主题时清除内联变量`。

---

### Task 5: 工作台骨架底色、入口页、棘轮守卫、阶段验收

**Files:**
- Create: `src/test/unit/styles/ratchets.test.ts`、`src/test/unit/styles/entry.test.ts`
- Modify: `src/renderer/index.html`、`src/renderer/services/startupOptimizer.ts`（去掉往页面里插 Google Fonts 样式表的那段）、`src/renderer/styles/main.css`（骨架底色）、必要时 `cursor-premium.css` / `theme-sync.css`（只删与下表底色打架的那几条声明）

**Interfaces:**
- Consumes: Task 1 的走查脚本；Task 2–4 的变量与主题运行时。
- Produces: `ratchets.test.ts` 里的两个基线常量 `IMPORTANT_BASELINE`、`ICON_GLYPH_BASELINE`，后续每个阶段结束时下调。

本阶段结束时各区域的底色（走查脚本断言，默认主题）：

| 选择器 | 期望底色 |
|---|---|
| `.titlebar`、`.activitybar`、`.statusbar`、`.tabs-wrapper`、`.bottom-panel` | `--mc-bg-app`（`rgb(11, 12, 14)`） |
| `.sidebar`、`.ai-panel` | `--mc-bg-sidebar`（`rgb(15, 17, 21)`） |
| `.editor-area`、`.editor-content`、`.welcome`、`.tab.active`、`.monaco-editor-background`、`.monaco-editor .margin` | `--mc-bg-editor`（`rgb(19, 21, 26)`） |

- [ ] **Step 1: 写失败的测试。**
  - `entry.test.ts`：`it("index.html 不从网络加载字体")`（不含 `fonts.googleapis.com` 的 `<link>`）；`it("首屏底色等于 --mc-bg-app")`（`index.html` 内联样式里 `body` 的 `background` 是 `#0B0C0E`，忽略大小写）；`it("startupOptimizer 不再插入网络字体")`（源文件不含 `fonts.googleapis.com`）。
  - `ratchets.test.ts`：`it("!important 不超过基线")`（`reachableFiles()` 的 `.css` 去注释后 `!important` 的总数 ≤ `IMPORTANT_BASELINE`）；`it("图标字形不超过基线")`（`reachableFiles()` 的 `.ts/.tsx/.css` 里，匹配 `/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2B00}-\u{2BFF}]/gu` 且不属于允许名单 `⌘ ⌥ ⇧ ⌃ ⌫ ⏎` 的字符总数 ≤ `ICON_GLYPH_BASELINE`）。两个基线先填 `0` 让测试失败，再填成当时的实测值。
- [ ] **Step 2:** 运行，期望失败；记下两个实测值。
- [ ] **Step 3:** 改 `index.html`（删两个 `preconnect` 和字体 `<link>`；`body` 底色 `#0B0C0E`、文字色 `#ECEEF4`；加载指示器的两处紫色改为 `rgba(124, 134, 255, 0.2)` 与 `#7C86FF`；`body` 字体栈改为规格的无衬线栈并在 `'SF Pro Text'` 后加 `'Segoe UI'`）；`tokens.css` 的 `--mc-font-sans` 同样加 `'Segoe UI'`；删掉 `startupOptimizer.ts` 里插字体的那段。CSP 的 `<meta>` 不动。
- [ ] **Step 4:** 在 `main.css` 给上表的选择器写底色（引用变量）。若走查发现某个区域的底色被 `cursor-premium.css` 或 `theme-sync.css` 里的声明压住，只删那一条声明（删 `!important` 声明会让基线下降，属于预期）。
- [ ] **Step 5:** 填入两个基线的实测值；`npm test` 全过。
- [ ] **Step 6: 阶段验收。** `npm run lint`（0 错误、警告 ≤ 517）、`npm test`、`npm run build`，然后 `APP_ROOT="$PWD" bash "$EV/lab/go.sh" walk phase1`。检查 `probe.json`：上表每个选择器的底色符合；每个尺寸 `overflowX === false`；`monaco.background === monaco.containerBackground`；`consoleErrors` 相比 `before` 没有新增（且不再有字体样式表被 CSP 拒绝的两条）。
- [ ] **Step 7: 主题抽查。** 走查脚本末尾依次 `applyTheme("github-light")`、`applyTheme("dracula")`、`applyTheme("mindcode-dark")` 各截一张 1440×900；目视确认浅色主题文字可读、没有半深半浅的区域，最后一张与切换前的默认主题截图一致。
- [ ] **Step 8:** 逐张看 `$EV/phase1/` 的截图，对照 `$EV/before/`，把发现的问题当场修掉（只限底色断层、文字不可读、布局因变量取值变化而错位这三类；其余留给对应阶段并记入台账）。
- [ ] **Step 9:** 提交 `refactor(styles): 工作台骨架底色走统一变量，入口页去掉网络字体，加棘轮守卫`。
