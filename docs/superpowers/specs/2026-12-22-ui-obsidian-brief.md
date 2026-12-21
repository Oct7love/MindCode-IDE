# MindCode AI-Native IDE 全局 UI/UX 视觉体系重构指令（用户原始规格，2026-12-22）

> 本文件是用户在 2026-12-22 给出的原始规格，原样存档，作为视觉与尺寸的唯一依据。
> 落地方式、与仓库现状的出入、以及据此做出的取舍，见同目录的
> `2026-12-22-ui-obsidian-design.md`。两份文件有出入时：数值以本文件为准，取舍以设计文档为准。

你现在是 MindCode 项目的首席桌面 UI/UX 架构师与资深 Electron + React + TypeScript 前端工程师。我们需要对当前仓库进行一次彻底、系统性、商业发布级的视觉与布局重构，使其达到与 Cursor、Linear、Raycast、Zed、Claude Desktop 正面竞争的精致桌面原生品质。

---

## 一、MindCode 产品背景与定位

- **产品名称**：MindCode
- **产品定位**：AI-Native IDE（AI 原生桌面集成开发环境）
- **技术栈**：Electron + React + TypeScript + Vite + Monaco Editor + Zustand + CSS Variables（跨平台支持 macOS 与 Windows）
- **重构目标**：在不破坏任何现有核心业务逻辑的前提下，彻底根治当前界面视觉廉价、三栏割裂、深色背景色相混乱、双平台窗口控件重叠、多层边框套娃、大量廉价 Emoji 以及多套历史 CSS Tokens 冲突的问题，打造具备独立品牌辨识度的旗舰级开发者工具。

---

## 二、硬性工程纪律（开始编码前必读）

1. **直接在现有真实项目源码上修改**：
   - 严禁新建独立的演示目录或静态 Demo 项目来替代原工程。
   - 开始编码前必须先执行 `git status` 与 `git diff`，检查并妥善保留用户已有的未提交修改。
2. **完整保留真实业务功能**：
   - 追踪真实组件渲染链路（从 `src/renderer/main.tsx` -> `src/renderer/App.tsx` 向下梳理）和 CSS 实际加载顺序，优先修改实际运行中的组件。
   - 完整保留现有的业务逻辑、Electron IPC 通信、AI 流式 API、工具调用（Tool Calls）、模型配置切换、文件树读写、Git 状态、集成终端以及 Monaco Editor 代码编辑功能。
   - 严禁使用写死的假数据替换真实业务功能，严禁随意删除已有功能入口。
3. **根治样式体系，禁止敷衍式修改**：
   - 严禁仅通过追加大量 `!important` 强行覆盖旧样式。
   - 严禁只改几个背景色变量就宣布重构完成；必须深入重构 DOM 层级、组件结构、间距节奏、边框嵌套与图标体系。
4. **视觉禁令（绝对红线）**：
   - 禁止大面积蓝紫色渐变、赛博朋克霓虹发光、泛滥的玻璃拟态或无意义背景光晕。
   - 禁止使用任何 Emoji 充当功能图标或模型图标（如 `💡`、`🔍`、`🔧`、`📝`、`🧠` 等必须 100% 替换为统一线宽的高质量线性 SVG 图标）。
   - 禁止卡片套卡片、输入框套输入框的多层边框嵌套。
   - 禁止网页 Dashboard 模板感与过度圆角。

---

## 三、最终确定的设计方向：MindCode Precision Obsidian

采用 **MindCode Precision Obsidian（精密黑曜石深色体系）**：

- **设计关键词**：`Premium` · `Minimal` · `Refined` · `Professional` · `Native` · `Calm` · `Developer-first` · `AI-native`
- **空间明度逻辑**：使用统一、低饱和度、中性的深色背景阶梯，通过细微明度差区分功能区，且遵循**“外围收敛、中央聚焦”**原则——让中央代码编辑器拥有最高的工作空间视觉优先级。
- **品牌色克制使用**：保留 MindCode 蓝紫品牌基因，但提炼为克制、高辨识度的靛蓝色 `#7C86FF`，仅用于当前激活指示条、主操作按钮、聚焦光环与 AI 核心状态点，绝不大面积铺底。

---

## 四、唯一权威 CSS Design Tokens 与尺寸规范

请将以下 Design Tokens 作为全局唯一权威基准收敛写入 `src/renderer/styles/tokens.css`：

```css
:root {
  /* 1. 背景与表面明度阶梯 (严格由暗到亮聚焦中央编辑器) */
  --mc-bg-app: #0B0C0E;          /* TitleBar, ActivityBar, StatusBar, Terminal 基底 */
  --mc-bg-sidebar: #0F1115;      /* Explorer 文件树面板, 右侧 AI Panel 基底 */
  --mc-bg-editor: #13151A;       /* 中央 Monaco Editor 与 Welcome 主画布 (最高工作焦点) */
  --mc-bg-composer: #161922;     /* AI Unified Composer 单一输入表面 */
  --mc-bg-elevated: #181B22;     /* 用户消息卡片、次级按钮表面 */
  --mc-bg-overlay: #1D2029;      /* 下拉菜单、Command Palette、悬浮气泡层 */

  /* 2. 交互反馈色 */
  --mc-bg-hover: rgba(255, 255, 255, 0.045);
  --mc-bg-active: rgba(124, 134, 255, 0.13);
  --mc-bg-selection: rgba(124, 134, 255, 0.22);

  /* 3. 文字颜色层级 (正文与占位文字对比度均 >= 4.5:1，符合 WCAG AA) */
  --mc-text-primary: #ECEEF4;    /* 主文字 (对比度 ~15.4:1) */
  --mc-text-secondary: #9BA1B0;  /* 次级文字、非激活文件名 (对比度 ~6.8:1) */
  --mc-text-muted: #6E7585;      /* 占位符、快捷键、辅助时间戳 (对比度 ~4.55:1，严禁比这更暗) */

  /* 4. 1px 极细微边框体系 (拒绝生硬亮灰粗框) */
  --mc-border-subtle: rgba(255, 255, 255, 0.06);
  --mc-border-default: rgba(255, 255, 255, 0.09);
  --mc-border-strong: rgba(255, 255, 255, 0.14);
  --mc-border-focus: rgba(124, 134, 255, 0.48);

  /* 5. MindCode 品牌强调色与语义状态色 */
  --mc-accent: #7C86FF;
  --mc-accent-hover: #8E97FF;
  --mc-accent-subtle: rgba(124, 134, 255, 0.14);
  --mc-text-on-accent: #0B0C0E;

  --mc-success: #3FB950;
  --mc-success-bg: rgba(63, 185, 80, 0.11);
  --mc-warning: #D29922;
  --mc-warning-bg: rgba(210, 153, 34, 0.12);
  --mc-danger: #F85149;
  --mc-danger-bg: rgba(248, 81, 73, 0.11);

  /* 6. 字体栈与字号层级 */
  --mc-font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Geist', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  --mc-font-mono: 'JetBrains Mono', 'Geist Mono', 'SF Mono', Menlo, Monaco, Consolas, monospace;

  --mc-fs-xs: 11px;              /* 状态栏、面板大写小标题、快捷键胶囊 */
  --mc-fs-sm: 12px;              /* 标签页、终端、工具栏按钮、面包屑 */
  --mc-fs-base: 12.75px;         /* 文件树、AI 消息正文、AI 输入框 */
  --mc-fs-code: 13px;            /* 编辑器代码字号 (行高 21px) */
  --mc-fs-md: 14px;              /* 空状态小标题、弹窗标题 */
  --mc-fs-lg: 20px;              /* 欢迎页 MindCode 品牌主标题 */

  /* 7. 间距、圆角、阴影与动效规范 */
  --mc-space-1: 4px;
  --mc-space-2: 8px;
  --mc-space-3: 12px;
  --mc-space-4: 16px;
  --mc-space-6: 24px;

  --mc-radius-sm: 4px;           /* 键帽、内联代码标签 */
  --mc-radius-md: 6px;           /* 按钮、列表选中项、搜索框 */
  --mc-radius-lg: 8px;           /* 消息块、文件修改卡片、下拉菜单 */
  --mc-radius-xl: 10px;          /* AI Composer 外框、Command Palette */

  --mc-shadow-overlay: 0 14px 38px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(255, 255, 255, 0.08);
  --mc-focus-ring: 0 0 0 3px rgba(124, 134, 255, 0.09);

  --mc-duration-fast: 120ms;
  --mc-duration-normal: 180ms;
  --mc-ease: cubic-bezier(0.16, 1, 0.3, 1);

  /* 8. 全局核心布局尺寸 (CSS 逻辑像素) */
  --mc-titlebar-height: 36px;
  --mc-activitybar-width: 44px;
  --mc-explorer-width: 228px;    /* 可拖拽范围 180px - 360px */
  --mc-aipanel-width: 368px;     /* 可拖拽范围 320px - 520px */
  --mc-editor-min-width: 380px;
  --mc-tabbar-height: 34px;
  --mc-breadcrumb-height: 28px;
  --mc-statusbar-height: 24px;
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

---

## 五、CSS 冲突排查与统一收敛方案

当前项目的 `src/renderer/styles/` 目录下同时存在多套历史样式文件：

- `mindcode-tokens.css`
- `tokens.css`
- `design-tokens.css`
- `chat-tokens.css`
- `main.css` / `global.css` / `ai-panel.css` / `components.css` / `editor.css`

**必须执行以下清理步骤**：

1. 在 `src/renderer/main.tsx` 和 `App.tsx` 中梳理所有 `.css` 导入顺序。
2. 将 `src/renderer/styles/tokens.css` 设为**唯一底层 Design Tokens 定义文件**（最先导入）。
3. 检查 `mindcode-tokens.css`、`design-tokens.css`、`chat-tokens.css` 中被现有组件引用的旧变量名（如 `--bg-primary`、`--chat-bg` 等），将它们全部桥接指向新的 `--mc-*` 变量（或直接在组件内替换为 `--mc-*` 并移除冗余 token 文件），彻底消除纯黑 `#000`、深蓝、发灰 `#1E1E1E` 混杂覆盖的根源。
4. 清理 `ai-panel.css` 和 `components.css` 中写死的硬编码背景色、粗边框和厚重 `box-shadow`。

---

## 六、各核心区域具体修改要求与对应源码文件

### A. 窗口配置与顶部标题栏 Title Bar

- **涉及文件**：`src/main/index.ts`、`src/renderer/components/TitleBar.tsx`、`src/renderer/components/MindCodeLogo.tsx`
- **具体重构要求**：
  1. **彻底修复双平台窗口控件同时出现的严重 Bug**：
     - 在 `src/main/index.ts` 校验 macOS 下 `titleBarStyle: 'hidden'` 及 `trafficLightPosition: { x: 12, y: 11 }`（适配 `36px` 标题栏垂直居中）。
     - 在 `TitleBar.tsx` 中根据操作系统平台严格互斥渲染：
       - **macOS**：左侧预留 `72px` 安全内边距给系统原生红黄绿按钮（绝不允许压住图标），**彻底不渲染**右上角自定义最小化/最大化/关闭三键。
       - **Windows / Linux**：左侧不留 `72px` 空白，从 `12px` 处直接展示 `17px` `MindCodeLogo` + 工作空间名称；最右侧渲染符合 Windows 原生规范的 `42px × 36px` 最小化、最大化、关闭按钮（关闭按钮 Hover 为 `#E81123` 白字）。
  2. **重构品牌 Logo (`MindCodeLogo.tsx`)**：废弃粗糙的 3D 多面体贴图效果，改为精致克制的双棱镜几何矢量 `M` SVG 组件（`#161924` 底块 + `rgba(124,134,255,0.38)` 细描边 + `#ECEEF4` 与 `#7C86FF` 几何折线），支持 `16px / 18px / 38px` 任意尺寸清晰显示。
  3. **中央全局搜索/命令面板入口**：高度 `24px`，宽度 `320px~380px` 弹性自适应，背景 `#14171F`，`1px solid var(--mc-border-subtle)`，圆角 `6px`；左侧 13.5px 线性搜索图标 + 工作空间搜索提示，右侧紧凑键帽（macOS 显示 `⌘P`，Windows 显示 `Ctrl+P`）。
  4. **右侧面板布局切换按钮组**：提供左侧栏（Explorer）、底部面板（Terminal）、右侧面板（AI Panel）三个 `26×26px` 线性切换图标，AI 面板开启态使用 `color: #7C86FF` 与 `background: rgba(124,134,255,0.12)`。

### B. 左侧功能栏 Activity Bar

- **涉及文件**：`src/renderer/components/ActivityBar.tsx`
- **具体重构要求**：
  1. 宽度固定 `44px`，背景 `var(--mc-bg-app)` (`#0B0C0E`)，右边框 `1px solid var(--mc-border-subtle)`。
  2. 移除原先顶部被裁切且带突兀白底的重复大 Logo（品牌标识已统一在 TitleBar）。
  3. 统一采用 `18px` 高质量线性 SVG 图标（如 Lucide / Codicons，描边统一 `1.55px`），点击热区 `32×32px`，圆角 `6px`。
  4. 顶部排列：文件管理、全局搜索、Git 管理（带精致角标）、调试、扩展；底部排列：账户入口、设置。
  5. 选中态清晰克制：左侧边缘显示 `2px` 宽、`#7C86FF` 品牌色短竖条，图标颜色 `#ECEEF4`，按钮底色 `rgba(255,255,255,0.06)`；未选中图标颜色 `#6E7585`，Hover 变为 `#9BA1B0`。

### C. 文件资源管理器 Explorer

- **涉及文件**：Explorer 相关组件、`src/renderer/hooks/usePanelLayout.ts`
- **具体重构要求**：
  1. 默认宽度 `228px`，背景 `var(--mc-bg-sidebar)` (`#0F1115`)。
  2. 面板标题栏高 `34px`，标题 `11px` 字重 `600` 颜色 `#6E7585`；Hover 面板时平滑浮现新建文件、新建文件夹、刷新、全部折叠图标按钮。
  3. **高信息密度文件树**：单行高度严格定为 `24px`，字号 `12.5px`，层级缩进 `14px` 并配 `1px solid rgba(255,255,255,0.05)` 纵向缩进引导细线；清晰展示文件夹展开箭头、文件类型图标、选中态高亮 (`rgba(124,134,255,0.14)`) 与右侧对齐的 Git 修改状态字母（`M` 为 `#D29922`，`U/A` 为 `#3FB950`）。
  4. **未打开项目时的空状态**：告别一整片空旷黑块，提供左对齐的紧凑引导说明与 `打开文件夹... (⌘O / Ctrl+O)` 按钮。

### D. 中央欢迎页面 Welcome Page（彻底推翻重做）

- **涉及文件**：`src/renderer/components/WelcomePage.tsx` 及主编辑区容器
- **具体重构要求**：
  1. 当处于无打开文件的欢迎状态时，隐藏上方孤立的 `Welcome` 标签栏，呈现纯粹完整的 `#13151A` 主画布。
  2. **彻底删除**原先居中堆砌的巨型多面体 Logo、大写口号、刺眼亮紫色大按钮以及四个臃肿的快捷键框。
  3. 重构为最大宽度 `520px` 的桌面原生左对齐效率面板：
     - **头部品牌区**：38px 几何矢量 `MindCodeLogo` + `MindCode` (20px, Font-weight 600) + 克制的 `AI-Native IDE` 细边胶囊标签 + 简明冷峻的一句话副标题。
     - **开始操作列表（Start）**：无重外框的紧凑动作行（行高 `36px`，圆角 `7px`，Hover 背景 `#181B22`），包含「打开文件夹」、「克隆 Git 仓库」、「新建 AI 对话」，左侧配 16px 线性图标，右侧对齐动态平台键帽。
     - **最近打开的项目（Recent Workspaces）**：接入项目真实最近打开列表，展示文件夹名、路径摘要与最近打开时间，支持一键恢复工作区。
     - **底部极简快捷键栏**：单行低干扰展示命令面板、内联编辑、集成终端快捷键与版本号。

### E. 中央代码编辑器与标签页

- **涉及文件**：Editor 包装组件、`src/renderer/styles/editor.css`
- **具体重构要求**：
  1. **多文件标签栏**：高度 `34px`，底色 `#0B0C0E`；当前激活标签背景 `#13151A`（与下方代码画布无缝衔接），顶部带 `1.5px` `#7C86FF` 激活细线；未保存状态以精致圆点标识，Hover 时平滑切换为关闭 `×` 按钮。
  2. **面包屑导航栏**：高度 `28px`，背景 `#13151A`，底边框 `1px solid rgba(255,255,255,0.045)`，字号 `11.5px`。
  3. **Monaco Editor 专属深色主题定制**：注册并应用与 `--mc-bg-editor` (`#13151A`) 完全一致的 Monaco 主题，杜绝编辑器内部底色与容器底色出现色差；调优行号 (`#4B5263` / `#9BA1B0`)、当前行背景 (`rgba(255,255,255,0.025)`)、选中文本背景 (`rgba(124,134,255,0.22)`)、内联 Diff 红绿对比度以及 `6px` 极细半透明滚动条。

### F. 右侧 AI 面板（核心竞争力，重点精雕细琢）

- **涉及文件**：
  - `src/renderer/components/AIPanel/AIPanel.tsx`
  - `src/renderer/components/AIPanel/EmptyState.tsx`
  - `src/renderer/components/AIPanel/UnifiedChatView.tsx`
  - `src/renderer/components/AIPanel/MessageItem.tsx`
  - `src/renderer/components/AIPanel/ChatComposer.tsx`
  - `src/renderer/components/AIPanel/ModeSelector.tsx`
  - `src/renderer/components/AIPanel/ModelPicker.tsx`
  - `src/renderer/styles/ai-panel.css`
- **具体重构要求**：
  1. **面板容器与顶部栏 (`AIPanel.tsx`)**：
     - 背景统一为 `#0F1115`，左边框 `1px solid rgba(255,255,255,0.06)`。
     - 顶部栏高度 `34px`，左侧显示当前会话标题（可点击切换历史）；右侧操作按钮（新建对话 `+`、历史记录、更多操作、关闭面板 `×`）全部改为 `24×24px` 干净的无底色幽灵图标按钮，**删除原先包裹这组按钮的黑色凹陷药丸底框**。
  2. **AI 空状态 (`EmptyState.tsx`)**：
     - **彻底移除**巨型发光图标框、模型大字自我介绍（如 `Hi, I'm Claude...`）以及全部 4 张带 Emoji 的功能卡片！
     - 改为下沉式（靠近输入框上方）的轻量自然引导：精致的 28px 品牌微光图标 + 一句简洁的开发场景提问 + 2~3 条纯线性图标轻量建议项，让用户的视觉重心自然落到底部 Composer。
  3. **AI 对话流与改码卡片 (`UnifiedChatView.tsx` & `MessageItem.tsx`)**：
     - **用户消息**：使用 `#181B22` 背景、`1px solid rgba(255,255,255,0.07)`、圆角 `8px` 的紧凑块展示，上方整齐排列已引用的文件小标签。
     - **AI 回复**：采用无气泡开放式排版以提升长代码与 Markdown 阅读体验（正文 `#D4D8E4`，行高 `1.6`）。
     - **思考过程与工具调用**：将思考耗时（Thinking）与读写文件、全局搜索等工具调用设计为紧凑、低干扰、可折叠的追踪条（`11.5px`），绝不喧宾夺主。
     - **代码块与 Diff 修改审查**：代码块配备清晰的顶部文件/语言栏与一键复制、应用修改按钮；涉及多文件变更时提供清晰的文件修改汇总卡片（展示 `+行数 / -行数` 及接受/拒绝操作）。
  4. **一体式 AI 输入框 (`ChatComposer.tsx`、`ModeSelector.tsx`、`ModelPicker.tsx`)**：
     - **彻底消灭多层框套框**！整个输入区域只能有**唯一一个外层圆角矩形表面**：`background: #161922; border: 1px solid rgba(255,255,255,0.09); border-radius: 10px;`（聚焦时 `focus-within` 变更为 `border-color: rgba(124,134,255,0.48)` 与柔和外发光）。
     - 容器内部无缝整合三层结构，**严禁给内部的 textarea 再加黑色背景或内边框**：
       - **顶层**：`@ 上下文` 按钮、添加附件入口与已引用文件药丸列表（紧凑 `20px` 高）。
       - **中层**：自适应高度多行 `textarea`（透明背景、无边框、字号 `12.75px`、占位文字 `#6E7585`）。
       - **底层工具栏**：左侧为 `ModeSelector`（Ask / Plan / Agent / Debug，配线性 SVG 图标）与 `ModelPicker`（**彻底移除粉色大脑 Emoji**，替换为简洁克制的几何矢量 SVG 模型图标 + 模型名称）；右侧为附件按钮与 `25×25px` 发送按钮（生成中无缝切换为停止生成方块按钮）。

### G. 底部集成终端与状态栏 Status Bar

- **涉及文件**：Terminal 相关组件、`src/renderer/components/StatusBar/`
- **具体重构要求**：
  1. 终端面板背景 `#0B0C0E`，顶部标签栏高 `30px`（终端 / 诊断问题 / 输出 / 性能），激活项带底部 `1.5px #7C86FF` 指示线。
  2. 状态栏高度固定 `24px`，背景 `#0B0C0E`，顶边框 `1px solid rgba(255,255,255,0.06)`，左右内边距 `12px`（解决原截图左右文字贴死窗口边缘的问题），字号 `11px`；左侧展示 Git 分支、错误与警告数，右侧展示行列号、缩进、编码、语言模式及 AI 服务状态。

---

## 七、跨平台兼容与响应式布局规则

1. **窗口尺寸全面适配**（`src/renderer/hooks/usePanelLayout.ts`）：
   - 在 `1920×1080`、`1440×900`、`1280×800`、`1024×768` 以及 `800px` 最小窗口宽度下均不得出现横向溢出、按钮挤压变形或文字重叠。
   - 面板分割线设置 `4px~5px` 透明拖拽热区，Hover 或拖拽时呈现 `1px #7C86FF` 细线反馈。
   - 当窗口宽度缩窄导致中央编辑器宽度即将低于 `380px` 时，支持自动优先折叠左侧 Explorer，保障核心代码区可用性。
2. **macOS 与 Windows 快捷键和中英文排版统一**：
   - 抽离统一的平台快捷键格式化工具函数：macOS 统一渲染 `⌘`、`⌥`、`⇧`（如 `⌘P`、`⌘L`、`⌘K`），Windows/Linux 统一渲染 `Ctrl+P`、`Ctrl+L`、`Ctrl+K`，杜绝在 macOS 上硬编码显示 `Ctrl+P`。
   - 统一界面语言层级规范（禁止同一组菜单一半中文一半随意拼写英文缩写，专有技术名词如 `Git`、`Agent`、`Diff`、`UTF-8`、`TypeScript` 保持标准大小写，中西文之间保持自然呼吸间距）。

---

## 八、分阶段开发执行顺序

请严格按以下五个阶段稳步推进，每完成一阶段确认编译通过：

- **第 1 阶段：代码探查与 CSS Design Tokens 统一** 检查 `git status`，梳理渲染树与样式引入链路，建立唯一权威 `tokens.css`，清理多套冲突 CSS 变量与硬编码旧颜色。
- **第 2 阶段：桌面外壳、导航与状态栏重构** 修复 `src/main/index.ts` 与 `TitleBar.tsx` 双平台窗口控件冲突，重构 `MindCodeLogo.tsx`、`ActivityBar.tsx` 与 `StatusBar`。
- **第 3 阶段：Explorer、欢迎页与编辑器区域重构** 重做 `WelcomePage.tsx`，升级资源管理器文件树密度与空状态，定制并同步 Monaco Editor 深色主题与标签页样式。
- **第 4 阶段：右侧 AI 面板与一体式 Composer 深度重构** 重构 `AIPanel.tsx`、`EmptyState.tsx`、`UnifiedChatView.tsx`、`MessageItem.tsx`、`ChatComposer.tsx`、`ModeSelector.tsx`、`ModelPicker.tsx`，彻底清除 Emoji 与多层嵌套框。
- **第 5 阶段：实机启动验证、回归测试与视觉走查迭代** 运行类型检查与构建，真实启动 Electron 桌面窗口逐项核验并修复一切视觉瑕疵。

---

## 九、功能回归测试与最终视觉验收标准（Definition of Done）

在宣布任务完成前，你必须亲自执行并通过以下全部检查：

1. **静态检查与构建**：运行项目的 TypeScript 类型检查（如 `npm run typecheck` / `tsc --noEmit`）、相关单元测试与 Vite/Electron 构建，确保 **0 报错**。
2. **真实启动 Electron 应用验证**：启动桌面端应用，检查并对比修改前后的真实界面效果，验证：
   - **状态 1（未打开项目欢迎页）**：无多余空标签栏、无廉价 3D 大图与亮紫大按钮，品牌展示克制高级，快捷入口与最近项目可正常点击触发。
   - **状态 2（打开真实代码仓库）**：文件树紧凑清晰、打开多文件标签切换流畅、Monaco 编辑器背景与全局无缝融合、底部终端与状态栏工作正常。
   - **状态 3（AI 对话与代码修改）**：空状态干净自然，Composer 为单一无嵌套高级输入表面，切换 Ask/Plan/Agent/Debug 模式与切换模型正常，发送流式对话、`@` 文件引用、代码块渲染与 Diff 审查完全正常。
3. **细节终检清单**：
   - [ ] 界面中 **0 个 Emoji 功能/模型图标**，100% 为统一线性/几何 SVG。
   - [ ] 顶部标题栏绝不同时出现 macOS 红绿灯与 Windows 右上角窗口三键。
   - [ ] 左、中、右、底四区背景明度过渡自然统一，视觉如出自同一支顶级设计团队之手。
   - [ ] 所有辅助文字与输入框占位文字清晰可读（对比度 >= 4.5:1）。
   - [ ] 在 `1920×1080`、`1280×800` 及 `800px` 窄窗口拖拽与面板折叠下均无布局崩坏。

如果实机检查发现任何间距失衡、残留旧边框、色块断层或对齐偏差，请主动继续迭代修复，直至达到可直接商业发布的品质。
