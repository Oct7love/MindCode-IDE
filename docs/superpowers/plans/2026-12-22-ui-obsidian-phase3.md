# 界面重构第三阶段：资源管理器、欢迎页与编辑器区 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 资源管理器、欢迎页、标签栏与面包屑、编辑器配色、底部面板与终端按规格重建，文件树显示真实的 Git 状态，窄高窗口下欢迎页不再重叠。

**Architecture:** 每个区域的样式搬进组件自己的 CSS、只用 `--mc-*`，同时删掉全局样式文件里对应的旧规则。Git 状态沿用第二阶段的 `useGitStatus`，由纯函数换算成文件树的标记。资源管理器从 `App.tsx` 里抽成独立组件。欢迎页按“有没有打开文件夹”给出两套开始操作。终端去掉自己的标题栏，由底部面板统一提供一层页签栏。

**Tech Stack:** React 18、Monaco 0.52、Vitest + Testing Library（jsdom）、Electron 30.5.1。

**Spec:** `docs/superpowers/specs/2026-12-22-ui-obsidian-design.md`（6.4、6.7、11.5、11.6、12.2、12.6）；尺寸与颜色见 `docs/superpowers/specs/2026-12-22-ui-obsidian-brief.md` 第六节 C、D、E、G.1。

## Global Constraints

- 不新增依赖，不改 `package.json`；不新增 `!important`；`ratchets.test.ts` 的两个基线只降不升，本阶段结束时下调（当前 594 / 235）。
- `npm run lint` 0 错误、警告 ≤ 506；新函数写返回类型；提交只在本机，信息格式 `类型(范围): 说明`（中文）。
- 命令前加 `export PATH=/opt/homebrew/opt/node@20/bin:$PATH`。
- 组件 CSS 里不写颜色字面量，只用 `--mc-*`（文件类型图标的类型色除外，它们是数据）。
- 保留的类名与测试标识：`.sidebar`、`.sidebar-title`、`.sidebar-body`、`.tree-header`、`.tree-row`、`.tree-row.selected`、`data-testid="tree-node-<文件名>"`、`.tabs-wrapper`、`.tab`、`.tab.active`、`data-testid="editor-tab-<文件名>"`、`data-testid="editor-tab-close-<文件名>"`、`data-dirty`、`.welcome`、`.welcome-recent-item`、`.editor-area`、`.editor-content`、`.bottom-panel`、`.bottom-panel-tabs`、`.bottom-tab`。
- 界面文案用中文，专有名词保持标准写法；快捷键文字一律经 `formatShortcut`，且必须真的能触发。
- 尺寸（规格）：侧栏标题栏 34px、标题 11px / 600；文件树行高 24px、字号 12.5px、每级缩进 14px；标签栏 34px、激活标签顶部 1.5px 强调色线；面包屑 28px、字号 11.5px；底部面板页签栏 30px、激活项底部 1.5px 强调色线；欢迎页内容最大宽 520px、动作行高 36px、圆角 7px；编辑器字号 13px、行高 21px、滚动条 6px。
- 只对已打开的工作区执行 git 查询，不对其他目录执行。

## Review Focus

1. Git 状态里的路径带子目录、带空格、或是重命名（`旧 -> 新`）—— 期望标记落在正确的文件上，重命名落在新路径上，其所在的各级文件夹显示“内部有改动”。（Task 1 测试）
2. 工作区根路径在 Windows 上用反斜杠 —— 期望面包屑和 Git 标记照常工作。（Task 1、Task 4 测试）
3. 欢迎页在很矮的窗口里（底部面板打开、高度不足 400px）—— 期望内容可滚动，页脚不压在别的元素上。（Task 3 测试 + Task 7 走查）
4. 最近项目列表为空、或读取 `localStorage` 抛错 —— 期望欢迎页照常显示，不出现空的小节标题。（Task 3 测试）
5. 文件名很长或打开很多标签 —— 期望标签栏横向滚动、单个标签不被压到看不见名字，面包屑中间截断而不是溢出。（Task 4 测试 + Task 7 走查）

---

### Task 1: 文件树——图标、密度、缩进线、Git 标记

**Files:**
- Create: `src/renderer/components/fileTree/gitDecorations.ts`、`src/test/unit/components/gitDecorations.test.ts`、`src/test/unit/components/VirtualFileTree.test.tsx`、`src/renderer/components/FileTree.css`
- Modify: `src/renderer/components/VirtualFileTree.tsx`、`src/renderer/components/McIcons.tsx`（加 `File`、`Folder`、`FolderOpen`）、`src/renderer/styles/main.css` / `cursor-premium.css` / `theme-sync.css` / `components.css` / `micro-interactions.css`（删 `.tree-row*`、`.tree-toggle`、`.tree-icon`、`.tree-label` 规则）

**Interfaces:**
- Produces（`gitDecorations.ts`）：
  ```ts
  export type GitLetter = "M" | "A" | "U" | "D" | "R" | "C";
  export type GitTone = "modified" | "added" | "deleted" | "conflict";
  export interface GitDecoration { letter: GitLetter; tone: GitTone; title: string }
  export interface GitDecorations { files: Map<string, GitDecoration>; folders: Set<string> }
  export const NO_DECORATIONS: GitDecorations;
  /** 路径一律按正斜杠、绝对路径做键；folders 是含有改动的各级文件夹（不含工作区根） */
  export function buildGitDecorations(files: GitFileStatus[], workspaceRoot: string): GitDecorations;
  export function normalizePath(path: string): string; // 反斜杠转正斜杠，去掉末尾斜杠
  ```
  状态到字母：`modified → M`、`added → A`、`untracked → U`、`deleted → D`、`renamed → R`、`conflicted → C`；色调：`M`、`R` 为 `modified`（`--mc-warning`），`A`、`U` 为 `added`（`--mc-success`），`D` 为 `deleted`（`--mc-danger`），`C` 为 `conflict`（`--mc-danger`）。`title` 是中文说明（“已修改”“新增”“未跟踪”“已删除”“已重命名”“有冲突”）。重命名的路径形如 `old -> new`，取 `new`；被引号包住的路径去掉引号。
- `VirtualFileTree` 新增属性：`gitDecorations?: GitDecorations`、`collapseSignal?: number`（数值变化时收起全部文件夹）。行结构：缩进引导线（每级一条 1px `--mc-border-faint` 竖线）、展开箭头（`McIcons.ChevronRight` / `ChevronDown`，12px）、类型图标（`McIcons.Folder` / `FolderOpen` / `File`，14px；文件图标颜色沿用 `getFileColor`）、名称、右对齐的 Git 字母（`data-testid="tree-git-<文件名>"`）或文件夹的小圆点（`data-testid="tree-git-dot-<文件夹名>"`）。行带 `role="treeitem"`、`aria-selected`、文件夹带 `aria-expanded`；容器 `role="tree"`。行高常量 24、基础缩进 8、每级 14。

- [ ] **Step 1: 写失败的测试。**
  - `gitDecorations.test.ts`：根 `/ws`、文件 `[{path:"src/a.ts",status:"modified"},{path:"src/new file.ts",status:"untracked"},{path:"docs/old.md -> docs/guide/new.md",status:"renamed"},{path:"gone.ts",status:"deleted"},{path:"\"quoted name.ts\"",status:"added"},{path:"x.ts",status:"conflicted"}]`（`staged` 任意）→ `files.get("/ws/src/a.ts")` 字母 `M` 色调 `modified`；`/ws/src/new file.ts` → `U` / `added`；`/ws/docs/guide/new.md` → `R` / `modified`，且 `files.has("/ws/docs/old.md")` 为假；`/ws/gone.ts` → `D` / `deleted`；`/ws/quoted name.ts` → `A`；`/ws/x.ts` → `C` / `conflict`；`folders` 恰为 `{"/ws/src","/ws/docs","/ws/docs/guide"}`。根为 `C:\\proj\\ws`、文件 `src/a.ts` → 键为 `C:/proj/ws/src/a.ts`，`folders` 含 `C:/proj/ws/src`。空数组 → `files.size === 0`、`folders.size === 0`。`normalizePath("C:\\a\\b\\")` → `"C:/a/b"`。
  - `VirtualFileTree.test.tsx`（`VirtualList` 用 `vi.mock` 换成直接渲染全部项的替身）：树为 `src/`（含 `a.ts`、`b.ts`）与 `README.md`，根级文件夹默认展开；传入上面的标记后，`tree-git-a.ts` 文字为 `M`，`tree-git-dot-src` 存在，`README.md` 行没有 Git 标记；`selected` 为 `a.ts` 的路径时该行带 `selected` 类且 `aria-selected="true"`；点击 `tree-node-src` 后子项消失且该行 `aria-expanded="false"`；重新渲染时把 `collapseSignal` 从 0 改为 1，子项消失；点击文件行以 `(路径, 名称)` 调用 `onSelect`。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现 `gitDecorations.ts`、三个图标、`VirtualFileTree.tsx`、`FileTree.css`（在组件里引入）。选中行底色 `--mc-bg-active`，悬停 `--mc-bg-hover`，名称颜色 `--mc-text-secondary`（选中 `--mc-text-primary`），有改动的文件名颜色跟随其色调。
- [ ] **Step 4:** 删掉全局样式文件里旧的文件树规则。
- [ ] **Step 5:** `npm test` 全过。
- [ ] **Step 6:** 提交 `feat(explorer): 文件树重建——24px 行、缩进引导线、线性图标与 Git 状态标记`。

---

### Task 2: 资源管理器外壳——标题栏、悬停操作、空状态

**Files:**
- Create: `src/renderer/components/Explorer.tsx`、`src/renderer/components/Sidebar.css`（现有同名文件未被引入，整体替换并在 `Explorer.tsx` 与 `App.tsx` 的侧栏容器处引入）、`src/test/unit/components/Explorer.test.tsx`
- Modify: `src/renderer/App.tsx`（侧栏标题改中文并用 `Explorer`；把 Git 文件列表传下去）、`src/renderer/hooks/useGitStatus.ts`（窗口重新获得焦点、收到 `mindcode:git-refresh` 事件时立即刷新；导出 `requestGitRefresh()`）、`src/renderer/hooks/useEditorFiles.ts` 或保存路径的调用处（保存成功后调用 `requestGitRefresh()`）、全局样式文件（删 `.sidebar*`、`.tree-header*`、`.drop-zone*` 旧规则后在 `Sidebar.css` 重写）

**Interfaces:**
- Consumes: Task 1 的 `buildGitDecorations`、`VirtualFileTree` 的新属性。
- Produces（`Explorer`）：
  ```ts
  interface ExplorerProps {
    workspaceRoot: string | null;
    workspaceName: string;
    tree: TreeNode[];
    selectedPath: string;
    contextMenuPath: string | null;
    gitFiles: GitFileStatus[];
    onOpenFolder: () => void;
    onSelect: (path: string, name: string) => void;
    onContextMenu: (e: React.MouseEvent, path: string, name: string, isFolder: boolean) => void;
    onLoadChildren: (path: string) => Promise<TreeNode[]>;
    onNewFile: (parentPath: string) => void;
    onNewFolder: (parentPath: string) => void;
    onRefresh: () => void;
  }
  ```
  有工作区时：一行 `.tree-header`（工作区名，11px / 600 / 大写不强制；右侧四个 22×22 的图标按钮——新建文件、新建文件夹、刷新、全部折叠，平时透明度 0，侧栏悬停或按钮获得焦点时显示；`data-testid="explorer-new-file" | "explorer-new-folder" | "explorer-refresh" | "explorer-collapse"`），下面是文件树。没有工作区时：左对齐的空状态（`data-testid="explorer-empty"`）——一句“还没有打开文件夹”、一句说明、一个“打开文件夹”按钮；不显示快捷键（打开文件夹没有可用的快捷键：菜单里写的是连按两次的组合，Electron 不支持）。
- 侧栏标题（`.sidebar-title`，34px）文案：资源管理器 / 搜索 / 源代码管理 / 运行和调试 / 扩展 / 设置。
- `useGitStatus.ts` 新增：`export function requestGitRefresh(): void`（派发 `window` 事件 `mindcode:git-refresh`）。

- [ ] **Step 1: 写失败的测试**（`Explorer.test.tsx`）：`workspaceRoot={null}` 时存在 `explorer-empty` 与“打开文件夹”按钮，点击触发 `onOpenFolder`，不存在 `.tree-header`；有工作区时显示工作区名、四个操作按钮各带中文 `aria-label`，点击分别触发 `onNewFile("/ws")`、`onNewFolder("/ws")`、`onRefresh()`；点击“全部折叠”后原先展开的子项消失；`gitFiles` 里有 `src/a.ts` 已修改时 `tree-git-a.ts` 为 `M`。另在 `useGitStatus.test.ts` 加：派发 `mindcode:git-refresh` 后 `git.status` 被再次调用；`requestGitRefresh()` 会派发该事件。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现 `Explorer.tsx`、`Sidebar.css`、`useGitStatus` 的两处刷新触发、保存后的刷新调用；`App.tsx` 改用 `Explorer` 并把侧栏标题改成中文。
- [ ] **Step 4:** 删全局样式文件里的旧规则。
- [ ] **Step 5:** `npm test` 全过。
- [ ] **Step 6:** 提交 `feat(explorer): 资源管理器标题栏、悬停操作与未打开文件夹时的空状态`。

---

### Task 3: 欢迎页

**Files:**
- Modify: `src/renderer/components/WelcomePage.tsx`、`src/renderer/components/WelcomePage.css`（现有文件未被引入，整体替换并引入）、`src/renderer/App.tsx`（传入 `hasWorkspace`、`workspaceName`）、`src/renderer/components/McIcons.tsx`（加 `MessagePlus`、`Clock`）、全局样式文件（删 `.welcome*`、`.shortcut*` 旧规则）
- Test: `src/test/unit/components/WelcomePage.test.tsx`

**Interfaces:**
- Produces：`WelcomePage` 的属性在现有的 `onOpenAI`、`onQuickOpen`、`onOpenTerminal`、`onOpenFolder`、`onOpenRecentFolder` 之外加 `hasWorkspace: boolean`、`workspaceName?: string`、`platform?: Platform`（默认 `getPlatform()`）。
- 结构（`.welcome` 是可纵向滚动的容器，内容块最大宽 520px、左对齐、整体在画布里水平居中、上下留白用 `padding`，**页脚在文档流里，不用绝对定位**）：
  1. 品牌区：38px `MindCodeLogo`、`MindCode`（20px / 600）、细边胶囊 `AI-Native IDE`、一句副标题——没有工作区时“打开一个文件夹，开始写代码。”，有工作区时“{工作区名} 已打开，还没有打开文件。”
  2. “开始”列表（`data-testid="welcome-start"`，每行 36px、圆角 7px、悬停 `--mc-bg-elevated`、左侧 16px 图标、右侧键帽）：
     - 没有工作区：打开文件夹（无键帽）、新建 AI 对话（`Mod+L`）、打开终端（`Mod+J`）。
     - 有工作区：搜索并打开文件（`Mod+P`）、新建 AI 对话（`Mod+L`）、打开终端（`Mod+J`）。
  3. “最近打开”（仅当列表非空）：最多 5 项，每项文件夹名、路径（中间截断）、相对时间；`.welcome-recent-item`，点击与回车触发 `onOpenRecentFolder(path)`。
  4. 页脚一行：命令面板（`Mod+Shift+P`）、行内编辑（`Mod+K`）、终端（`Mod+J`）与版本号 `APP_VERSION`，字号 `--mc-fs-xs`、颜色 `--mc-text-muted`，窄时自动换行。
- 不再有：大 Logo 容器、大写口号、实心强调色大按钮、四个带边框的快捷键卡片、“Powered by Claude”。

- [ ] **Step 1: 写失败的测试**（`recentWorkspaces` 用 `vi.mock`）：
  - `hasWorkspace={false}`、`platform="mac"`：“开始”里三项依次是“打开文件夹”“新建 AI 对话”“打开终端”，后两项的键帽是 `⌘L`、`⌘J`，第一项没有键帽；点击分别触发 `onOpenFolder`、`onOpenAI`、`onOpenTerminal`。
  - `hasWorkspace={true}`、`workspaceName="demo-app"`：第一项是“搜索并打开文件”，键帽 `⌘P`，点击触发 `onQuickOpen`；页面上没有“打开文件夹”；副标题含 `demo-app`。
  - `platform="win"`：键帽为 `Ctrl+L`、`Ctrl+J`。
  - 最近项目有两项时显示名称、路径，点击第一项以其路径调用 `onOpenRecentFolder`；按回车同样触发；列表为空时不出现“最近打开”标题；`getRecentWorkspaces` 抛错时页面仍渲染出“开始”列表。
  - 页脚包含版本号；容器的 `textContent` 不含图标字形（`iconGlyphs` 为空）；不存在文字 “Powered by”。
  - 页脚元素的类名对应的 CSS 规则里没有 `position: absolute`（读取 `WelcomePage.css` 断言文件中不出现 `position: absolute` 与 `position: fixed`）。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 重写组件与样式；`App.tsx` 传入 `hasWorkspace={Boolean(workspace.workspaceRoot)}`、`workspaceName`；删旧规则。
- [ ] **Step 4:** `npm test` 全过。
- [ ] **Step 5:** 提交 `feat(welcome): 欢迎页重做为左对齐的效率面板，按是否已打开文件夹给出开始操作`。

---

### Task 4: 标签栏与面包屑

**Files:**
- Create: `src/renderer/components/EditorTabs.css`、`src/renderer/components/EditorBreadcrumb.tsx`、`src/test/unit/components/EditorTabs.test.tsx`、`src/test/unit/components/EditorBreadcrumb.test.tsx`
- Modify: `src/renderer/components/EditorTabs.tsx`、`src/renderer/App.tsx`（有激活文件时在标签栏下渲染面包屑）、全局样式文件（删 `.tabs-wrapper`、`.tabs-scroll`、`.tab*` 旧规则）

**Interfaces:**
- Produces：`export function breadcrumbSegments(filePath: string, workspaceRoot: string | null): string[]` —— 文件在工作区内时返回相对路径的各段（不含工作区根），否则返回文件名一段；反斜杠与正斜杠都认。`export const EditorBreadcrumb: React.FC<{ filePath: string; workspaceRoot: string | null }>` —— `.breadcrumb`（28px、底色 `--mc-bg-editor`、底边 1px `--mc-border-faint`、字号 11.5px），各段之间用 `McIcons.ChevronRight`（10px），最后一段颜色 `--mc-text-secondary`、其余 `--mc-text-muted`；段数多于 4 时中间折叠成“…”，保留第一段和最后两段。
- `EditorTabs`：`openFiles` 为空时返回 `null`。标签高 34px、标签栏底色 `--mc-bg-app`；激活标签底色 `--mc-bg-editor`、顶部 1.5px `--mc-accent`；未保存时在关闭按钮的位置显示 6px 圆点（`data-testid="editor-tab-dirty-<文件名>"`），悬停或聚焦该标签时换成关闭按钮；关闭按钮用 `McIcons.Close`（12px）并带 `aria-label="关闭 <文件名>"`；标签带 `role="tab"`、`aria-selected`，容器 `role="tablist"`。标签最小宽 96px、最大宽 220px，名称超长省略；容器横向滚动、隐藏滚动条。

- [ ] **Step 1: 写失败的测试。**
  - `EditorBreadcrumb.test.tsx`：`breadcrumbSegments("/ws/src/utils/greet.ts", "/ws")` → `["src","utils","greet.ts"]`；`("C:\\ws\\src\\a.ts", "C:\\ws")` → `["src","a.ts"]`；`("/other/x.ts", "/ws")` → `["x.ts"]`；`("/ws/a.ts", null)` → `["a.ts"]`；`("/ws-other/a.ts", "/ws")` → `["a.ts"]`（前缀相同但不是子目录）。渲染 6 段路径时文本里有“…”、第一段和最后两段，没有中间的段。
  - `EditorTabs.test.tsx`：`openFiles=[]` 时容器为空；两个文件时存在 `role="tablist"` 与两个 `role="tab"`，激活的带 `aria-selected="true"` 与类 `active`；未保存的文件有 `editor-tab-dirty-<名>` 且 `data-dirty="true"`；点击 `editor-tab-close-<名>` 以其 id 调用 `onCloseFile` 且不触发 `onSwitchFile`；点击标签触发 `onSwitchFile`；关闭按钮的 `aria-label` 为“关闭 <名>”。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现并在 `App.tsx` 接入；删旧规则。
- [ ] **Step 4:** `npm test` 全过。
- [ ] **Step 5:** 提交 `feat(editor): 标签栏重建，无文件时不占位；新增路径面包屑`。

---

### Task 5: 编辑器配色与容器

**Files:**
- Modify: `src/renderer/services/monacoObsidianTheme.ts`、`src/renderer/components/CodeEditor.tsx`（字号 13、行高 21、滚动条 6px、字体栈用规格的等宽栈）、`src/renderer/styles/editor.css`、`src/renderer/styles/cursor-premium.css`（删强制 Monaco 字号 / 行高的规则）
- Test: `src/test/unit/services/monacoObsidianTheme.test.ts`

**Interfaces:**
- Produces：`OBSIDIAN_MONACO_THEME.colors` 的取值（与 `tokens.css` 对应的项由测试核对）：`editor.background`、`editorGutter.background`、`minimap.background` = `--mc-bg-editor`；`editor.foreground` = `#D4D8E4`；`editorLineNumber.foreground` = `--mc-editor-line-number`（`#4B5263`）；`editorLineNumber.activeForeground` = `#9BA1B0`（规格 E.3）；`editor.lineHighlightBackground` = `#FFFFFF06`；`editor.selectionBackground` = `#7C86FF38`；`editor.inactiveSelectionBackground` = `#7C86FF1F`；`editorCursor.foreground` = `--mc-accent`；浮层类（`editorWidget`、`editorSuggestWidget`、`editorHoverWidget`、`peekViewResult`、`peekViewTitle`）底色 = `--mc-bg-overlay`，边框 `#FFFFFF17`；`peekViewEditor.background` = `--mc-bg-sidebar`；括号匹配、查找高亮、建议高亮里的紫色换成 `#7C86FF` 加透明度；Diff：`diffEditor.insertedTextBackground` `#3FB95026`、`diffEditor.removedTextBackground` `#F8514926`、`diffEditor.insertedLineBackground` `#3FB95014`、`diffEditor.removedLineBackground` `#F8514914`；滚动条滑块 `#FFFFFF1A` / `#FFFFFF2E` / `#FFFFFF3D`。`rules` 不变。
- 编辑器选项：`fontSize` 默认 13、`lineHeight` 21、`fontFamily` 用 `'JetBrains Mono', 'Geist Mono', 'SF Mono', Menlo, Monaco, Consolas, monospace`、`scrollbar: { verticalScrollbarSize: 6, horizontalScrollbarSize: 6, useShadows: false }`。
- `editor.css`：去掉编辑器四周的强调色焦点边框；能不用 `!important` 的规则去掉 `!important`（Monaco 自己的内联样式或更高特异性确实压不过的才保留，逐条在注释里写明原因）。

- [ ] **Step 1: 写失败的测试**（`monacoObsidianTheme.test.ts`）：上面列出的每一项逐个断言（与变量对应的项通过 `rootVars(tokens.css)` 取值比较，忽略大小写）；所有颜色都匹配 `#rrggbb` 或 `#rrggbbaa`；`colors` 的任何取值里不出现旧紫色 `8b5cf6`、`6366f1`、`3b82f6`（忽略大小写）。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 更新主题数据与编辑器选项；清理 `editor.css` 与 `cursor-premium.css` 的相关规则。
- [ ] **Step 4:** `npm test` 全过；`npm run build` 通过。
- [ ] **Step 5:** 提交 `feat(editor): Obsidian 编辑器配色按规格精调，13px / 21px，6px 滚动条，去掉焦点外框`。

---

### Task 6: 底部面板与终端

**Files:**
- Create: `src/renderer/components/BottomPanel.css`、`src/test/unit/components/BottomPanel.test.tsx`
- Modify: `src/renderer/components/BottomPanel.tsx`、`src/renderer/components/Terminal.tsx`、`src/renderer/components/Terminal.css`（现有文件未被引入，整体替换并引入）、`src/renderer/components/LSP/DiagnosticsPanel.tsx` 与 `.css`（去字形、颜色走变量）、`src/renderer/styles/components.css`（删 `.bottom-panel*`、`.bottom-tab*`、`.terminal-*` 旧规则）

**Interfaces:**
- `BottomPanel`：一层 30px 的页签栏（`.bottom-panel-tabs`，`role="tablist"`）：终端 / 问题 / 性能，每个带 14px 图标（`McIcons.Terminal`、`Warning`、新增的 `Activity`），激活项文字 `--mc-text-primary`、底部 1.5px `--mc-accent`；右侧：终端页签激活时显示“清空”（`data-testid="bottom-panel-clear"`），始终显示“关闭面板”（`data-testid="bottom-panel-close"`）。面板底色 `--mc-bg-app`、顶边 1px `--mc-border-subtle`。
- `Terminal`：改为 `forwardRef`，暴露 `{ clear(): void }`；去掉自己的 `.terminal-header`（页签、清空、关闭都由 `BottomPanel` 提供）；初始没有欢迎语那一行；输入行里的 `<input>` 透明底、无边框、无圆角、无外发光，字体与输出一致（`--mc-font-mono`、`--mc-fs-sm`）；提示符的用户名 `--mc-success`、目录 `--mc-accent`、符号 `--mc-text-muted`；输出里的错误行 `--mc-danger`。`onClose` 属性不再需要，删除。
- “问题”页签：`DiagnosticsPanel` 现在没有数据来源（设置诊断的地方是个 TODO）。本任务只做去字形与配色，空状态文案写“没有发现问题”；数据接入不在本阶段（记入台账，状态栏的计数已是真实的）。

- [ ] **Step 1: 写失败的测试**（`BottomPanel.test.tsx`，`Terminal`、`DiagnosticsPanel`、`MetricsDashboard` 用 `vi.mock` 换成带 `data-testid` 的替身，其中 `Terminal` 的替身用 `forwardRef` 暴露一个可断言的 `clear`）：页签栏里恰有三个 `role="tab"`，文字为“终端”“问题”“性能”；`activeTab="terminal"` 时终端页签 `aria-selected="true"` 且存在 `bottom-panel-clear`，切到 `diagnostics` 时不存在；点击“问题”以 `"diagnostics"` 调用 `onTabChange`；点击 `bottom-panel-close` 调用 `onClose`；点击 `bottom-panel-clear` 调用终端替身的 `clear`；容器 `textContent` 的 `iconGlyphs` 为空。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现；删旧规则。
- [ ] **Step 4:** `npm test` 全过。
- [ ] **Step 5:** 提交 `feat(panel): 底部面板合并为单层页签栏，终端输入行与画布融为一体`。

---

### Task 7: 阶段验收

**Files:**
- Modify: `.superpowers/lab/walk.js`（不入库；同步到证据目录）、`src/test/unit/styles/ratchets.test.ts`、`src/renderer/styles/legacy-bridge.css`（删不再被引用的旧名；删之前对照构建产物确认没有 Tailwind 工具类依赖）

- [ ] **Step 1:** `walk.js` 增加探针：文件树行高、标签栏高、面包屑高、底部页签栏高、侧栏标题栏高；`tree-git-index.ts` 与 `tree-git-draft.ts` 的文字；无文件时 `.tabs-wrapper` 不存在；底部面板打开、窗口 1024×768 与 800×600 时欢迎页页脚的包围盒不与“开始”“最近打开”相交；新增截图：有工作区但无文件的欢迎页（已有 `01b`）、底部面板打开时的欢迎页（先关掉所有标签）。
- [ ] **Step 2:** 清理映射里不再被引用的旧名；下调两个棘轮基线。
- [ ] **Step 3:** `npm run lint`（0 错误、警告 ≤ 506）、`npm test`、`npm run build`，然后 `APP_ROOT="$PWD" bash .superpowers/lab/go.sh walk phase3`。
  期望：没有失败步骤；文件树行高 24、标签栏 34、面包屑 28、底部页签栏 30、侧栏标题栏 34；`index.ts` 的 Git 字母 `M`、`draft.ts` 为 `U`；每个尺寸无横向溢出、`editorWidth ≥ 380`；Monaco 实际底色等于容器底色，主题来回切换后首个关键字颜色与初始一致；控制台无新增报错。
- [ ] **Step 4:** 逐张看截图（两种欢迎页、五个尺寸的仓库视图、终端、底部面板打开时的欢迎页、浅色主题），对照规格 C、D、E、G.1 检查间距、对齐、密度，发现问题当场修。
- [ ] **Step 5:** 提交 `chore(ui): 第三阶段验收——下调棘轮基线，清理不再引用的旧变量`。
