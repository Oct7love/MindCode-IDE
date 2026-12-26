# 界面重构第二阶段：桌面外壳、导航与状态栏 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 标题栏按平台互斥渲染并带面板开关，ActivityBar、状态栏按规格重建，窗口变窄时编辑器始终不低于 380px，界面上的快捷键按平台显示。

**Architecture:** 平台判断与快捷键格式化是渲染进程里的纯函数；面板的可见性与宽度由一个纯函数 `resolveLayout` 从“用户意图 + 窗口宽度”算出，`usePanelLayout` 只负责保存意图和接事件。各区域的样式搬进组件自己的 CSS 并只用 `--mc-*`，同时删掉 `main.css`、`cursor-premium.css`、`theme-sync.css` 里对应的旧规则。Git 状态由一个共享 hook 轮询一次，供状态栏、ActivityBar 角标（以及第三阶段的文件树）使用；诊断计数由 `CodeEditor` 写进一个小 store，状态栏只读 store，不直接碰 Monaco。

**Tech Stack:** React 18、Zustand、Electron 30.5.1、Vitest + Testing Library（jsdom）。

**Spec:** `docs/superpowers/specs/2026-12-22-ui-obsidian-design.md`（6.3、6.7、11.4、11.11、11.12、12.2、12.3）；尺寸与颜色见 `docs/superpowers/specs/2026-12-22-ui-obsidian-brief.md` 第六节 A、B、G 与第七节。

## Global Constraints

- 不新增依赖，不改 `package.json`；不新增 `!important`；`ratchets.test.ts` 的两个基线只降不升，本阶段结束时下调。
- `npm run lint` 0 错误、警告 ≤ 517；新函数写返回类型；提交只在本机，信息格式 `类型(范围): 说明`（中文）。
- 命令前加 `export PATH=/opt/homebrew/opt/node@20/bin:$PATH`。
- 组件 CSS 里不写颜色字面量，只用 `--mc-*`；唯一例外是 Windows 关闭按钮悬停的 `#E81123` 与白字（规格 A.1 指定的系统色）和 Logo 的品牌色（规格 A.2）。
- 保留的类名与测试标识：`.titlebar`、`.activitybar`、`.activitybar-top`、`.activitybar-bottom`、`.activity-action`、`.statusbar`、`.sidebar`、`.sidebar-body`、`.sidebar-title`、`.tree-header`、`.editor-area`、`.ai-panel`、`data-testid="activity-bar" | "activity-explorer" | "activity-search" | "status-bar" | "editor-area"`。
- 新增的测试标识：`titlebar`、`titlebar-search`、`titlebar-menu`、`titlebar-toggle-sidebar`、`titlebar-toggle-panel`、`titlebar-toggle-ai`、`window-controls`、`window-minimize`、`window-maximize`、`window-close`、`activity-git`、`activity-debug`、`activity-extensions`、`activity-settings`、`activity-git-badge`。
- 界面文案用中文，专有名词保持标准写法；界面上出现的快捷键必须真的能触发。
- 尺寸（规格）：标题栏 36px；ActivityBar 44px、图标 18px、热区 32×32、圆角 6px；状态栏 24px、左右内边距 12px、字号 11px；Explorer 默认 228（180–360）；AI 面板默认 368（320–520）；编辑器最小 380；窗口最小宽度 800。
- 主进程（`src/main`）里的值导入用相对路径，不用路径别名。

## Review Focus

1. 窗口宽度在两种布局结果的分界点附近来回变化（例如 1003 ↔ 1004）时面板反复出现 / 消失 —— 期望结果只由当前宽度和意图决定，同一输入永远得到同一结果，不依赖上一次结果。（Task 5 测试）
2. 用户在窄窗口里手动打开一侧面板、再拖宽窗口 —— 期望被自动让出的另一侧回来，用户手动关掉的不回来。（Task 5 测试）
3. 拖拽分割线时把面板拖到会挤压编辑器的宽度 —— 期望拖拽被限制住，而不是面板突然消失。（Task 5 测试）
4. 未知或带版本后缀的平台字符串（Linux、未来的 UA 写法）—— 期望按 Windows/Linux 的写法显示快捷键并渲染自绘窗口按钮，不崩溃。（Task 1 测试）
5. 工作区不是 Git 仓库或 `git.status` 失败 —— 期望状态栏显示“无 Git 仓库”，ActivityBar 不显示角标，不抛错。（Task 7 测试）

---

### Task 1: 平台判断与快捷键格式化

**Files:**
- Create: `src/renderer/utils/platform.ts`、`src/test/unit/utils/platform.test.ts`

**Interfaces:**
- Produces:
  - `export type Platform = "mac" | "win" | "linux"`
  - `export function detectPlatform(userAgent: string): Platform` —— 含 `Mac` → `"mac"`；含 `Windows` → `"win"`；其余 → `"linux"`。
  - `export function getPlatform(): Platform` —— `detectPlatform(navigator.userAgent)`。
  - `export function formatShortcut(shortcut: string, platform?: Platform): string` —— 入参用 `+` 连接，修饰键写 `Mod`（mac 上是 ⌘，其余是 Ctrl）、`Ctrl`、`Alt`、`Shift`，最后一段是按键。mac：修饰键按 `⌃ ⌥ ⇧ ⌘` 的顺序拼在按键前，不加分隔符（`Mod+Shift+F` → `⇧⌘F`，`Ctrl+\`` → `⌃\``）；其余平台：`Ctrl+Shift+F`、`Ctrl+\``、`Alt+…`，按 `Ctrl、Alt、Shift` 的顺序。单字母按键一律大写；`Enter`、`Escape`、`Backspace`、`Tab` 等具名按键 mac 上写 `↵`、`Esc`、`⌫`、`Tab`，其余平台原样。

- [ ] **Step 1: 写失败的测试**（`platform.test.ts`）：
  - `detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ... Electron/30.5.1")` → `"mac"`；`"... (Windows NT 10.0; Win64; x64) ..."` → `"win"`；`"... (X11; Linux x86_64) ..."` → `"linux"`；`""` 和 `"SomethingNew/1.0"` → `"linux"`。
  - `formatShortcut("Mod+P", "mac")` → `"⌘P"`；`("Mod+P", "win")` → `"Ctrl+P"`；`("Mod+Shift+F", "mac")` → `"⇧⌘F"`；`("Mod+Shift+F", "linux")` → `"Ctrl+Shift+F"`；`("Mod+L", "mac")` → `"⌘L"`；`("Mod+K", "win")` → `"Ctrl+K"`；``("Mod+`", "mac")`` → ``"⌘`"``；``("Ctrl+`", "mac")`` → ``"⌃`"``；`("Mod+Alt+Shift+p", "mac")` → `"⌥⇧⌘P"`；`("Mod+Alt+Shift+p", "win")` → `"Ctrl+Alt+Shift+P"`；`("Enter", "mac")` → `"↵"`；`("Enter", "win")` → `"Enter"`；`("Mod+,", "mac")` → `"⌘,"`；`("F5", "mac")` → `"F5"`。
- [ ] **Step 2:** `npx vitest run src/test/unit/utils/platform.test.ts`，期望失败（模块不存在）。
- [ ] **Step 3:** 实现 `platform.ts`。
- [ ] **Step 4:** 测试通过。
- [ ] **Step 5:** 提交 `feat(ui): 平台判断与按平台显示快捷键的工具函数`。

---

### Task 2: 外壳用的线性图标

**Files:**
- Create: `src/renderer/components/McIcons.tsx`、`src/test/unit/components/McIcons.test.tsx`

**Interfaces:**
- Produces: `export interface McIconProps { size?: number; className?: string }`；`export const McIcons: Record<McIconName, React.FC<McIconProps>>`，其中
  `McIconName = "Files" | "Search" | "SourceControl" | "Debug" | "Extensions" | "Settings" | "Menu" | "PanelLeft" | "PanelBottom" | "PanelRight" | "WindowMinimize" | "WindowMaximize" | "WindowRestore" | "WindowClose" | "Plus" | "Close" | "History" | "More" | "ChevronDown" | "ChevronRight" | "Terminal" | "Warning" | "ErrorCircle" | "Check" | "Refresh" | "FilePlus" | "FolderPlus" | "CollapseAll" | "Sparkle" | "GitBranch" | "Dot"`。
  每个图标都是 `viewBox="0 0 24 24"`、`fill="none"`、`stroke="currentColor"`、`stroke-width="1.55"`、圆头圆角、`aria-hidden="true"`，默认 `size` 18。四个 `Window*` 图标用于 Windows 窗口按钮，线宽 1、默认 `size` 10、`viewBox="0 0 10 10"`、直角端点。第三、四阶段需要的图标到时再往这个文件里加。

- [ ] **Step 1: 写失败的测试**：遍历 `Object.entries(McIcons)`，逐个 `render(<Icon />)`，断言：渲染出恰好一个 `svg`；`aria-hidden="true"`；`stroke="currentColor"`；`fill="none"`；名字不以 `Window` 开头的 `stroke-width="1.55"` 且宽高 18，以 `Window` 开头的 `stroke-width="1"` 且宽高 10；传 `size={24}` 时宽高为 24；传 `className="x"` 时 svg 带该类名。另断言 `Object.keys(McIcons)` 包含上面列出的全部名字。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现。路径自己画，风格统一（几何简洁、无填充）；不要从现有的 `icons.tsx` 复制实心路径。
- [ ] **Step 4:** 测试通过。
- [ ] **Step 5:** 提交 `feat(ui): 外壳用的统一线性图标`。

---

### Task 3: 重画 MindCodeLogo

**Files:**
- Modify: `src/renderer/components/MindCodeLogo.tsx`（整体替换）、`src/renderer/styles/theme-sync.css`（删 `.mindcode-logo`、`.welcome-logo-container` 相关规则与 `@keyframes logoFloat`）、`src/renderer/styles/legacy-bridge.css`（删 8 个 `--logo-*`）
- Test: `src/test/unit/components/MindCodeLogo.test.tsx`

**Interfaces:**
- Produces: `export const MindCodeLogo: React.FC<{ size?: number; className?: string }>`，默认 `size` 18。一个 `viewBox="0 0 24 24"` 的 svg：圆角 5.5 的底块 `#161924`，1px 描边 `rgba(124,134,255,0.38)`，上面是一笔几何折线的 `M`——左半 `#ECEEF4`、右半 `#7C86FF`（线宽 2、圆角连接）。没有滤镜、渐变、投影、动画。带 `role="img"` 与 `aria-label="MindCode"`。

- [ ] **Step 1: 写失败的测试**：`render(<MindCodeLogo />)` 得到 `role="img"`、`aria-label="MindCode"`、宽高 18；`size={38}` 时宽高 38；容器内不存在 `filter`、`linearGradient`、`radialGradient` 元素；svg 没有内联 `style`；包含颜色 `#161924`、`#ECEEF4`、`#7C86FF`（忽略大小写，在 `outerHTML` 里查）。
- [ ] **Step 2:** 运行，期望失败（现在有滤镜和渐变）。
- [ ] **Step 3:** 重写组件；删掉 `theme-sync.css` 里上述规则和映射里的 `--logo-*`。
- [ ] **Step 4:** `npx vitest run src/test/unit/components/MindCodeLogo.test.tsx src/test/unit/styles` 通过。
- [ ] **Step 5:** 提交 `feat(ui): 重画 MindCodeLogo 为几何矢量标识`。

---

### Task 4: 窗口参数

**Files:**
- Create: `src/main/window-options.ts`、`src/test/unit/main/window-options.test.ts`
- Modify: `src/main/index.ts`（`createWindow` 改用它）

**Interfaces:**
- Produces: `export const WINDOW_BACKGROUND = "#0B0C0E"`；`export function titleBarOptions(platform: NodeJS.Platform): Pick<Electron.BrowserWindowConstructorOptions, "frame" | "titleBarStyle" | "trafficLightPosition" | "backgroundColor">` —— 所有平台 `frame: false`、`titleBarStyle: "hidden"`、`backgroundColor: WINDOW_BACKGROUND`；仅 `darwin` 带 `trafficLightPosition: { x: 12, y: 11 }`。只用 `import type` 引入 Electron 的类型。

- [ ] **Step 1: 写失败的测试**：`titleBarOptions("darwin")` 深等于 `{ frame: false, titleBarStyle: "hidden", backgroundColor: "#0B0C0E", trafficLightPosition: { x: 12, y: 11 } }`；`titleBarOptions("win32")` 与 `("linux")` 深等于不带 `trafficLightPosition` 的对象；`WINDOW_BACKGROUND` 忽略大小写等于 `tokens.css` 的 `--mc-bg-app`。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现；`createWindow` 里用 `...titleBarOptions(process.platform)` 取代原来的 `frame`、`titleBarStyle`、`backgroundColor` 三行。
- [ ] **Step 4:** 测试通过；`npx tsc -p tsconfig.main.json --noEmit` 无错误。
- [ ] **Step 5:** 提交 `fix(window): macOS 红绿灯位置适配 36px 标题栏，窗口底色与界面一致`。

---

### Task 5: 面板布局规则

**Files:**
- Create: `src/renderer/hooks/panelLayout.ts`、`src/test/unit/hooks/panelLayout.test.ts`
- Modify: `src/renderer/hooks/usePanelLayout.ts`、`src/renderer/App.tsx`（用解析后的可见性与宽度；分割线改用类名）、`src/renderer/styles/main.css`（分割线样式）

**Interfaces:**
- Produces（`panelLayout.ts`，纯函数、无 React）：
  ```ts
  export const LAYOUT = {
    activityBar: 44,
    editorMin: 380,
    explorer: { default: 228, min: 180, max: 360 },
    ai: { default: 368, min: 320, max: 520 },
  } as const;
  export type Side = "explorer" | "ai";
  export interface LayoutIntent {
    windowWidth: number;
    explorerOpen: boolean;   // 用户想要资源管理器开着
    aiOpen: boolean;         // 用户想要 AI 面板开着
    explorerWidth: number;   // 用户设定的宽度
    aiWidth: number;
    lastOpened: Side | null; // 最近一次由用户主动打开的一侧
  }
  export interface LayoutResult {
    explorerVisible: boolean;
    aiVisible: boolean;
    explorerWidth: number;
    aiWidth: number;
    editorWidth: number;
  }
  export function resolveLayout(intent: LayoutIntent): LayoutResult;
  /** 拖拽某一侧时允许的最大宽度（另一侧按当前解析结果占位） */
  export function maxDragWidth(side: Side, intent: LayoutIntent): number;
  ```
  规则：先把两个宽度夹到各自的范围里。可分配宽度 `room = windowWidth − 44 − 380`。两侧都想开且 `explorerWidth + aiWidth ≤ room` → 都显示。放不下时让出一侧：`lastOpened === "explorer"` 让出 AI，否则让出资源管理器。只剩一侧时，它的宽度取 `max(该侧最小值, min(设定宽度, room))`。`editorWidth = windowWidth − 44 − 可见面板宽度之和`。`maxDragWidth(side)` = `min(该侧最大值, room − 另一侧可见时的宽度)`，且不小于该侧最小值。
- Produces（`usePanelLayout` 的返回值在现有字段之外）：`explorerVisible`、`aiVisible`、`toggleSidebar()`、`openSidebar()`、`toggleAI()`、`openAI()`。现有的 `sidebarCollapsed`（= `!explorerVisible`）、`sidebarWidth`、`aiPanelWidth`（解析后的值）、`showAI`（= `aiVisible`）、`setSidebarCollapsed`、`setShowAI` 保留，调用方不用全改；两个 setter 在“从关到开”时把 `lastOpened` 记为对应一侧。hook 监听 `window` 的 `resize`。

- [ ] **Step 1: 写失败的测试**（`panelLayout.test.ts`，默认意图为两侧都开、宽度取默认值、`lastOpened: null`）：
  - 宽 1920 / 1440 / 1280 / 1024：两侧都显示，宽度 228 与 368，`editorWidth` 分别为 1280 / 800 / 640 / 384。
  - 宽 1003（`room` 579 < 596）：资源管理器让出，AI 显示 368，`editorWidth` 591。
  - 宽 800：资源管理器让出，AI 368，`editorWidth` 388。
  - 宽 800、`aiWidth: 520`：AI 被压到 376，`editorWidth` 380。
  - 宽 800、`lastOpened: "explorer"`：AI 让出，资源管理器 228，`editorWidth` 528。
  - 宽 800、`lastOpened: "explorer"` 之后把宽度改回 1440：两侧都显示（被让出的一侧回来）。
  - `aiOpen: false`、宽 1440：只显示资源管理器；再把宽度改到 800 和回到 1440，AI 始终不显示（手动关掉的不回来）。
  - 宽度越界：`explorerWidth: 50` → 180；`explorerWidth: 999` → 360；`aiWidth: 100` → 320；`aiWidth: 999`、宽 1920 → 520。
  - 性质：对宽 800 到 2000 之间每隔 7 的取值、四种开关组合、三种 `lastOpened`，`editorWidth ≥ 380`；且 `resolveLayout` 对同一入参调用两次结果深等（不依赖历史）。
  - `maxDragWidth("explorer", 默认意图在宽 1280)` → `min(360, 856 − 368)` = 360；宽 1024 → `600 − 368` = 232；`maxDragWidth("ai", 默认意图在宽 1024)` → `600 − 228` = 372。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现 `panelLayout.ts`。
- [ ] **Step 4:** 改 `usePanelLayout.ts`：保存意图（两个开关、两个宽度、`lastOpened`）和 `windowWidth`，返回值里的可见性与宽度一律来自 `resolveLayout`；拖拽时用 `maxDragWidth` 限制；默认值与范围改用 `LAYOUT`；`ACTIVITY_BAR_WIDTH` 用 `LAYOUT.activityBar`。
- [ ] **Step 5:** 改 `App.tsx`：侧栏与 AI 面板的渲染条件用 `layout.explorerVisible` / `layout.aiVisible`；⌘/Ctrl+B、⌘/Ctrl+L、⌘/Ctrl+Shift+F、⌘/Ctrl+,、菜单事件里对侧栏和 AI 面板的开合改调 `toggleSidebar` / `openSidebar` / `toggleAI` / `openAI`；点 ActivityBar 的页签时调用 `openSidebar()`；AI 分割线去掉内联样式，用类名 `ai-panel-resizer`。
- [ ] **Step 6:** `main.css` 里两条分割线的样式：5px 透明热区、`cursor: col-resize`，悬停或拖拽时中间出现 1px `var(--mc-accent)`；删掉旧的分割线样式。
- [ ] **Step 7:** `npx vitest run src/test/unit/hooks src/test/unit/components/App.test.tsx` 通过；`npm test` 全过。
- [ ] **Step 8:** 提交 `feat(layout): 编辑器不低于 380px 的面板布局规则，面板宽度与默认值按规格`。

---

### Task 6: 标题栏

**Files:**
- Modify: `src/renderer/components/TitleBar.tsx`、`src/renderer/components/TitleBar.css`（整体替换）、`src/renderer/App.tsx`（传入开关状态与回调；搜索入口打开“文件”模式的命令面板；删除 `.chat-fab` 按钮）、`src/renderer/styles/main.css` / `cursor-premium.css` / `theme-sync.css`（删 `.titlebar*`、`.chat-fab` 规则）
- Test: `src/test/unit/components/TitleBar.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `getPlatform` / `formatShortcut`；Task 2 的 `McIcons`；Task 3 的 `MindCodeLogo`；Task 5 的 `explorerVisible` / `aiVisible` / `toggleSidebar` / `toggleAI`。
- Produces:
  ```ts
  interface TitleBarProps {
    workspaceName?: string;
    platform?: Platform;            // 默认 getPlatform()；测试里显式传入
    sidebarVisible: boolean;
    bottomPanelVisible: boolean;
    aiVisible: boolean;
    onToggleSidebar: () => void;
    onToggleBottomPanel: () => void;
    onToggleAI: () => void;
    onSearchClick: () => void;
  }
  ```
  结构（自左向右）：mac —— 72px 留白、Logo（17px）、工作区名；win/linux —— 12px 起 Logo、应用菜单按钮（`titlebar-menu`）、工作区名。中间：搜索入口按钮（`titlebar-search`，高 24、宽 `clamp(320px, 28vw, 380px)`、底色 `--mc-bg-input`、1px `--mc-border-subtle`、圆角 6；左侧 13.5px 搜索图标，文字为有工作区时“搜索 {工作区名}”、否则“搜索文件”，右侧键帽 `formatShortcut("Mod+P")`）。右侧：三个 26×26 的开关（`titlebar-toggle-sidebar`、`-panel`、`-ai`），各带 `aria-pressed` 和中文 `title`（“切换侧栏 (⌘B)”之类，用 `formatShortcut`）；AI 开关按下时文字色 `--mc-accent`、底色 `--mc-accent-subtle`，其余两个按下时文字色 `--mc-text-primary`、底色 `--mc-bg-pressed`。win/linux 最右是 `window-controls`：三个 42×36 的按钮，关闭按钮悬停 `#E81123` 白字。mac 不渲染 `window-controls` 和 `titlebar-menu`。整条可拖动（`-webkit-app-region: drag`），所有按钮 `no-drag`。窗口宽度不足时先隐藏工作区名，再缩短搜索框（最小 200px），不允许重叠。

- [ ] **Step 1: 写失败的测试**（`TitleBar.test.tsx`，三个开关回调用 `vi.fn()`）：
  - `platform="mac"`：不存在 `window-controls`、`titlebar-menu`；`titlebar-search` 的文字含 `⌘P`；根元素带类 `titlebar--mac`。
  - `platform="win"`：存在 `window-controls`、`window-minimize`、`window-maximize`、`window-close`、`titlebar-menu`；`titlebar-search` 含 `Ctrl+P`；根元素不带 `titlebar--mac`。
  - `platform="linux"`：与 win 相同的断言。
  - `workspaceName="demo-app"`：搜索入口文字含“搜索 demo-app”；不传时含“搜索文件”。
  - 点击三个开关分别触发对应回调各一次；`aiVisible={true}` 时 `titlebar-toggle-ai` 的 `aria-pressed="true"`，`false` 时为 `"false"`；另两个同理。
  - 点击 `titlebar-search` 触发 `onSearchClick`。
  - win 下点击 `window-close` 调用 `window.electronAPI.closeWindow`（测试里给 `window.electronAPI` 一个带 `vi.fn()` 的替身）。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 重写 `TitleBar.tsx` 与 `TitleBar.css`。
- [ ] **Step 4:** 改 `App.tsx`：传入新属性；`onSearchClick` 里先 `setCommandPaletteMode("files")` 再打开；删除 `.chat-fab` 的按钮与 `AppIcons.Chat16` 的使用；删三个全局样式文件里的 `.titlebar*` 与 `.chat-fab` 规则。
- [ ] **Step 5:** `npx vitest run src/test/unit/components` 通过；`npm test` 全过。
- [ ] **Step 6:** 提交 `feat(titlebar): 标题栏按平台互斥渲染，加入搜索入口与三个面板开关`。

---

### Task 7: Git 状态共享 hook 与 ActivityBar

**Files:**
- Create: `src/renderer/hooks/useGitStatus.ts`、`src/test/unit/hooks/useGitStatus.test.ts`、`src/test/unit/components/ActivityBar.test.tsx`
- Modify: `src/renderer/components/ActivityBar.tsx`、`src/renderer/components/ActivityBar.css`（整体替换并在组件里引入）、`src/renderer/App.tsx`、`src/renderer/styles/main.css` / `cursor-premium.css` / `theme-sync.css`（删 `.activitybar*`、`.activity-action*` 规则）

**Interfaces:**
- Produces（`useGitStatus.ts`）：
  ```ts
  export interface GitSummary { isRepo: boolean; branch: string; staged: number; unstaged: number; changed: number; files: GitFileStatus[] }
  export const NO_GIT: GitSummary;                                   // isRepo false，其余为空 / 0
  export function summarizeGit(branch: string, files: GitFileStatus[]): GitSummary; // changed = files.length
  export function useGitStatus(workspaceRoot: string | null): GitSummary;           // 进入时取一次，之后每 5 秒；失败或非仓库返回 NO_GIT
  ```
- Produces（`ActivityBar`）：属性在现有的 `tab`、`onTabChange` 之外加 `gitChangeCount?: number`。顶部五个按钮（资源管理器、搜索、源代码管理、运行和调试、扩展），底部只有设置；**不渲染账户按钮**。每个按钮带中文 `title` 和 `aria-label`，当前项 `aria-current="page"` 并带类 `active`。`gitChangeCount > 0` 时源代码管理按钮右上角显示角标（`activity-git-badge`，超过 99 显示 `99+`）。
  样式：宽 `--mc-activitybar-width`、底色 `--mc-bg-app`、右边框 1px `--mc-border-subtle`；按钮 32×32、圆角 6、图标 18px、颜色 `--mc-text-muted`，悬停 `--mc-text-secondary`；当前项颜色 `--mc-text-primary`、底色 `--mc-bg-pressed`，按钮左侧贴栏边有一条 2px 宽、16px 高、圆角的 `--mc-accent` 竖条（用伪元素画，不是 `border-left`）。

- [ ] **Step 1: 写失败的测试。**
  - `useGitStatus.test.ts`：`summarizeGit("main", [])` → `{ isRepo: true, branch: "main", staged: 0, unstaged: 0, changed: 0, files: [] }`；三个文件其中一个 `staged: true` → `staged: 1, unstaged: 2, changed: 3`；`NO_GIT.isRepo === false`。用 `renderHook`：`window.mindcode.git.isRepo` 返回 `{ data: false }` 时结果等于 `NO_GIT`；`isRepo` 抛错时结果等于 `NO_GIT` 且不抛；`workspaceRoot` 为 `null` 时不调用任何 git 接口。
  - `ActivityBar.test.tsx`：渲染后存在 `activity-explorer`、`activity-search`、`activity-git`、`activity-debug`、`activity-extensions`、`activity-settings` 六个按钮，**不存在**标题或标签含“账户”或 `Account` 的元素；`tab="git"` 时只有 `activity-git` 带 `aria-current="page"`；点击 `activity-search` 以 `"search"` 调用 `onTabChange`；`gitChangeCount={3}` 时 `activity-git-badge` 文字为 `3`，`0` 或未传时不存在，`120` 时为 `99+`。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现 hook 与组件、样式；`App.tsx` 调一次 `useGitStatus(workspace.workspaceRoot)`，把 `changed` 传给 ActivityBar。
- [ ] **Step 4:** 删三个全局样式文件里的 `.activitybar*`、`.activity-action*` 规则。
- [ ] **Step 5:** `npm test` 全过。
- [ ] **Step 6:** 提交 `feat(activitybar): 重建 ActivityBar，图标统一、去掉账户按钮、加 Git 改动角标`。

---

### Task 8: 状态栏

**Files:**
- Create: `src/renderer/stores/useMarkerStore.ts`、`src/test/unit/stores/useMarkerStore.test.ts`、`src/test/unit/components/StatusBarView.test.tsx`
- Modify: `src/renderer/components/StatusBar/StatusBar.tsx`、`StatusBar.css`（整体替换）、`src/renderer/components/CodeEditor.tsx`（订阅 marker 变化写进 store）、`src/renderer/components/LSP/LSPStatus.tsx` 与 `LSPStatus.css`、`src/renderer/components/EncodingPicker.tsx`、`src/renderer/App.tsx`（把 Git 摘要传给状态栏）、`src/renderer/styles/main.css` / `cursor-premium.css` / `theme-sync.css`（删 `.statusbar*`、`.status-item*` 规则）

**Interfaces:**
- Consumes: Task 7 的 `GitSummary`；Task 2 的 `McIcons`。
- Produces（`useMarkerStore.ts`）：`export function countMarkers(markers: { severity: number }[]): { errors: number; warnings: number }`（`severity === 8` 计错误，`=== 4` 计警告）；`export const useMarkerStore`（Zustand）：`{ errors: number; warnings: number; setCounts(counts): void }`。
- `StatusBar` 的属性：去掉自己取 Git 的逻辑，改收 `git: GitSummary`；其余属性不变。
- 结构：左侧——分支（`GitBranch` 图标 + 分支名，非仓库时显示“无 Git 仓库”）、改动数（有改动时“{changed} 处改动”）、诊断（`errors + warnings > 0` 时显示错误图标 + 数、警告图标 + 数；都为 0 时不显示）、索引状态（文字不变，前面的字形换成图标或 6px 圆点）。右侧——行列、缩进、编码、语言、LSP 状态、AI 生成中（`useAIStore` 的 `isLoading` 为真时显示强调色圆点 +“AI 生成中”）、缩放（只在不是 100% 时显示“{n}%”，没有放大镜字形）。高 `--mc-statusbar-height`、底色 `--mc-bg-app`、顶边 1px `--mc-border-subtle`、左右内边距 12px、字号 `--mc-fs-xs`、文字 `--mc-text-muted`，可点击项悬停 `--mc-bg-hover` 与 `--mc-text-secondary`。下拉选择器底色 `--mc-bg-overlay`、阴影 `--mc-shadow-overlay`、圆角 8。

- [ ] **Step 1: 写失败的测试。**
  - `useMarkerStore.test.ts`：`countMarkers([{severity:8},{severity:8},{severity:4},{severity:2},{severity:1}])` → `{ errors: 2, warnings: 1 }`；`countMarkers([])` → 全 0；`setCounts` 后 store 的值更新。
  - `StatusBarView.test.tsx`（`window.mindcode` 用现有的测试替身；`LSPStatus` 用 `vi.mock` 换成空组件）：`git={NO_GIT}` 时显示“无 Git 仓库”；`git={summarizeGit("main", 三个文件)}` 时显示 `main` 和“3 处改动”；store 里 `errors: 2, warnings: 1` 时出现 `data-testid="status-errors"` 文字 `2` 和 `status-warnings` 文字 `1`，全 0 时两者都不存在；`zoomPercent={100}` 时不出现 `100%`，`125` 时出现 `125%`；容器的 `textContent` 不匹配棘轮测试里的图标字形正则；`activeFile` 为 `a.ts` 时显示 `TypeScript` 和 `UTF-8`；`cursorPosition={{line:10,column:5}}` 时显示“行 10，列 5”。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现 store；`CodeEditor.tsx` 在挂载时用 `monaco.editor.onDidChangeMarkers` 订阅，回调里 `setCounts(countMarkers(monaco.editor.getModelMarkers({})))`，卸载时退订并清零。
- [ ] **Step 4:** 重写状态栏与样式；`LSPStatus`、`EncodingPicker` 里的字形换成 `McIcons` 或 CSS 圆点，颜色走变量。
- [ ] **Step 5:** 删三个全局样式文件里的 `.statusbar*`、`.status-item*` 规则。
- [ ] **Step 6:** `npm test` 全过（`src/test/unit/components/CodeEditor.test.tsx` 若因新订阅而失败，在它的 Monaco 替身里补上 `onDidChangeMarkers` 与 `getModelMarkers`）。
- [ ] **Step 7:** 提交 `feat(statusbar): 重建状态栏，Git 与诊断用真实数据，去掉字形图标`。

---

### Task 9: 阶段验收

**Files:**
- Modify: `.superpowers/lab/walk.js`（不入库；同步到证据目录）、`src/test/unit/styles/ratchets.test.ts`（下调基线）、`src/renderer/styles/legacy-bridge.css`（删本阶段后不再被引用的旧名）

- [ ] **Step 1:** `walk.js` 增加：AI 面板的开合改用 `titlebar-toggle-ai`；一段 Windows 布局——用调试协议 `Emulation.setUserAgentOverride` 把 UA 换成 Windows 的并重载，截 `19-windows-1440.png`、`19-windows-800.png`，探针记录 `window-controls` 是否存在；探针记录 `ui.win.getWindowButtonPosition()`、标题栏 / 状态栏高度、ActivityBar 宽度、每个尺寸的 `editorWidth`。
- [ ] **Step 2:** 用 `node .superpowers/lab/names.mjs "$PWD"` 找出映射里已无人引用的旧名并删除（原 `tokens.css` / `global.css` 那 63 个与 Tailwind 同名的照旧保留）；`npx vitest run src/test/unit/styles` 通过。
- [ ] **Step 3:** 把两个棘轮基线改成当时的实测值（都应低于 624 / 260）。
- [ ] **Step 4:** `npm run lint`（0 错误、警告 ≤ 517）、`npm test`、`npm run build`，然后 `APP_ROOT="$PWD" bash .superpowers/lab/go.sh walk phase2`。
  期望（`probe.json`）：没有失败步骤；`.titlebar` 高 36、`.statusbar` 高 24、`.activitybar` 宽 44；mac 下不存在 `window-controls`，红绿灯位置 `{x:12,y:11}`；Windows 段存在 `window-controls`；每个尺寸 `overflowX === false` 且 `editorWidth ≥ 380`；800 宽时资源管理器自动让出；控制台无新增报错；Monaco 底色仍等于容器底色。
- [ ] **Step 5:** 逐张看 `phase2/` 的截图（欢迎页、打开仓库的五个尺寸、终端、Windows 两张、浅色主题），对照规格 A、B、G 检查间距、对齐、图标粗细一致、激活态，发现问题当场修。
- [ ] **Step 6:** 提交 `chore(ui): 第二阶段验收——下调棘轮基线，清理不再引用的旧变量`。
