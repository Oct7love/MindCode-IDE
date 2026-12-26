# 界面重构第四阶段：AI 面板与一体式输入框 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 右侧 AI 面板按规格重建：34px 面板头、贴近输入框的轻量空状态、只有一层表面的输入框、无气泡的对话流、低干扰的思考 / 工具追踪条、统一配色的代码块，全部图标换成线性 SVG，功能一项不少。

**Architecture:** 真正被渲染的是 `AIPanel → UnifiedChatView → AssistantMessage / MarkdownRenderer / ToolBlock …`。把 `UnifiedChatView.tsx` 里内联的输入区和模式下拉抽进 `ChatComposer.tsx`、`ModeSelector.tsx`（替换这两个文件里没人渲染的旧实现），`UnifiedChatView` 只做编排。图标集中到 `McIcons` 和一个按“工具名 / 上下文类型 / 模式”取图标的小模块。每个组件的样式搬进自己的 CSS、只用 `--mc-*`，同时删掉 `ai-panel.css` 与 `UnifiedChatView.css` 里对应的旧规则。业务逻辑（`useChatEngine`、`useComposerState`、store、IPC）不改，只有两处小的数据改动：用户消息保存发送时引用的上下文；附件按钮复用粘贴图片的处理函数。

**Tech Stack:** React 18、Zustand、Vitest + Testing Library（jsdom）、Electron 30.5.1。

**Spec:** `docs/superpowers/specs/2026-12-22-ui-obsidian-design.md`（6.5、6.7、7.9、7.14、11.7、11.8、12.1、12.4、12.5）；尺寸与颜色见 `docs/superpowers/specs/2026-12-22-ui-obsidian-brief.md` 第六节 F。

## Global Constraints

- 不新增依赖，不改 `package.json`；不新增 `!important`；`ratchets.test.ts` 的两个基线只降不升，本阶段结束时下调（当前 440 / 209）。
- `npm run lint` 0 错误、警告 ≤ 492；新函数写返回类型；提交只在本机，信息格式 `类型(范围): 说明`（中文）。
- 命令前加 `export PATH=/opt/homebrew/opt/node@20/bin:$PATH`；每条命令先 `cd` 到 worktree 根。
- 组件 CSS 里不写颜色字面量，只用 `--mc-*`（语法高亮的记号色除外，它们走现有的 `--syntax-*` / 映射变量）。
- **涉及样式的结论必须有实机证据**：单元测试（jsdom 不加载全局样式）不能证明“没有框 / 有留白”，要用走查脚本读计算样式或看截图。
- 保留的类名与选择器（冒烟脚本与走查脚本依赖）：`.ai-panel`、`.ai-ctx-bar`、`.ai-ctx-btn[title="新建对话"]`、`.ai-ctx-btn[title="历史对话"]`、`.unified-messages`、`.unified-msg-user`、`.ai-composer`、`.ai-composer-input textarea`、`.ai-composer-stop`、`.ai-composer-send`、`.ai-composer-img`、`.ai-mode-trigger`、`.ai-mode-option`、`.ai-mode-option-label`、`.ai-model-trigger`、`.ai-model-option`、`.ai-model-option-name`、`.unified-confirm-dialog`、`.unified-confirm-actions button`、`.code-block-content.clickable`、`.message-plan`。
- 界面文案用中文，专有名词保持标准写法（Agent、Plan、Debug、Ask、Git、Diff）；快捷键文字一律经 `formatShortcut`，且必须真的能触发——**模式菜单里 Agent 旁的 `Ctrl+I` 不触发切换模式（它是行内对话的键），删掉**。
- 尺寸（规格 F）：面板头 34px，按钮 24×24；面板底色 `--mc-bg-sidebar`、左边 1px `--mc-border-subtle`；用户消息 `--mc-bg-elevated`、1px `--mc-border-subtle`、圆角 8px；助手正文 `--mc-text-prose`、行高 1.6；追踪条字号 11.5px；输入框表面 `--mc-bg-composer`、1px `--mc-border-default`、圆角 10px，`:focus-within` 时边框 `--mc-border-focus` 加 `--mc-focus-ring`；上下文药丸高 20px；输入文字 `--mc-fs-base`、占位 `--mc-text-muted`；发送 / 停止按钮 25×25；模型下拉宽 240–268px。
- `useChatEngine.ts` 在另一条线上有未提交的改动，本阶段对它只做一处加字段的小改动（Task 5）。
- 不发真实请求；不动 `src/main/**`。

## Review Focus

1. 模型名、文件名、对话标题很长 —— 期望在 320px 宽的面板里省略显示，不撑破面板，不把相邻按钮挤出去。（Task 10 走查：把对话改成 80 个字的标题、引用一个 60 个字符的文件名，面板拖到 320px，量头部按钮与输入框工具栏是否仍在面板内）
2. 消息里有很长的不换行字符串、很宽的代码行、表格 —— 期望面板不出现横向滚动，代码在块内滚动。（Task 10 走查）
3. 当前模型不支持图片时粘贴、拖入或点击附件 —— 期望三条路径给出同一句“当前模型暂不支持图片输入”，不静默丢弃。（Task 4 测试）
4. 旧对话里的消息没有 `contexts`、带 `thinkingContent`、工具名或状态不在已知列表里 —— 期望照常渲染、用默认图标，不报错。（Task 5、6 测试）
5. 检查点对应的文件已被删除或读不出来；回滚失败 —— 期望卡片仍列出文件（不显示行数），失败时保留条目并显示原因，不静默清空。（Task 2 测试）

---

### Task 1: 图标

**Files:**
- Modify: `src/renderer/components/McIcons.tsx`、`src/test/unit/components/McIcons.test.tsx`
- Create: `src/renderer/components/AIPanel/aiIcons.ts`、`src/renderer/components/AIPanel/ModelGlyph.tsx`、`src/test/unit/components/aiIcons.test.tsx`

**Interfaces:**
- Produces（`McIcons` 新增，24 网格、1.55 描边）：`At`、`Image`、`ArrowUp`、`ArrowDown`、`Stop`（实心圆角方块，`fill="currentColor"`）、`Copy`、`Pencil`、`Globe`、`Book`、`Braces`、`TextSelect`、`Diff`、`Undo`、`Infinity`、`ListChecks`、`Bug`、`Message`、`Brain`。
- Produces（`aiIcons.ts`）：
  - `toolIcon(name: string): React.FC<McIconProps>` —— `workspace_listDir → Folder`、`workspace_readFile → File`、`workspace_writeFile → Pencil`、`workspace_search → Search`、`editor_getActiveFile → File`、`terminal_execute → Terminal`、`git_status → GitBranch`、`git_diff → Diff`，其余 `Sparkle`。
  - `toolLabel(name: string): string` —— 依次为“列出目录”“读取文件”“写入文件”“搜索”“当前文件”“终端”“Git 状态”“Git 差异”；未知的把下划线换成空格原样显示。
  - `contextIcon(type: string): React.FC<McIconProps>` —— `file → File`、`selection → TextSelect`、`folder → Folder`、`symbol → Braces`、`error → Warning`、`terminal → Terminal`、`diff → Diff`、`codebase → Search`、`web → Globe`、`docs → Book`、`git → GitBranch`，其余 `File`。
  - `MODE_OPTIONS: { mode: AIMode; label: string; Icon: React.FC<McIconProps> }[]` —— 顺序 Agent（`Infinity`）、Plan（`ListChecks`）、Debug（`Bug`）、Ask（`Message`，`mode: "chat"`）。没有快捷键字段。
- Produces（`ModelGlyph.tsx`）：`ModelGlyph: React.FC<{ family: ModelFamily; size?: number }>`，输出一个 `<svg data-family={family} aria-hidden>`；两个家族两种抽象几何形（不使用厂商商标图形）：`claude` 为圆内接菱形，`gpt` 为同心双环。

- [ ] **Step 1: 写失败的测试**
  - `McIcons.test.tsx` 增加：上面 18 个名字都存在、渲染出 `svg[viewBox="0 0 24 24"]`。
  - `aiIcons.test.tsx`：对上面列出的每个已知键断言返回的组件；未知键返回默认；`toolLabel("my_custom_tool")` 为 `"my custom tool"`；`MODE_OPTIONS.map(o => o.label)` 为 `["Agent","Plan","Debug","Ask"]`；`ModelGlyph` 两个家族渲染的 `svg` 内容不同且带 `data-family`。
- [ ] **Step 2:** 运行这两个测试文件，期望失败（名字不存在）。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** 运行，期望通过。
- [ ] **Step 5:** 提交 `feat(ai): AI 面板用的线性图标与模型几何图形`。

### Task 2: 面板头与“待确认的修改”卡片

**Files:**
- Modify: `src/renderer/components/AIPanel/AIPanel.tsx`、`AIPanel.css`
- Create: `src/renderer/components/AIPanel/PendingChanges.tsx`、`PendingChanges.css`、`src/renderer/components/AIPanel/lineChanges.ts`、`src/test/unit/components/AIPanel.test.tsx`、`src/test/unit/components/PendingChanges.test.tsx`、`src/test/unit/components/lineChanges.test.ts`

**Interfaces:**
- `AIPanel`（属性不变：`onClose`、`width`、`isResizing`）：
  - 头部 `.ai-ctx-bar` 高 34px。左侧是一个按钮 `data-testid="ai-title"`，文字是当前对话标题（省略显示），点击开合历史列表（`aria-expanded`）。右侧四个 `.ai-ctx-btn.mc-icon-button`（24×24）：`title="新建对话"`、`title="历史对话"`、`title="更多操作"`（`data-testid="ai-more"`）、`title="关闭面板"`。
  - “更多操作”菜单（`role="menu"`，点外面或按 Esc 关闭）三项：`重命名`（把标题换成输入框，Enter 提交调用 `renameConversation(id, 新标题)`，Esc 取消，空白不提交）、`清空对话`（`clearConversation(id)`）、`删除对话`（`deleteConversation(id)`）。
  - 头部下方渲染 `<PendingChanges />`（不再限定 Agent 模式：只要有未确认的检查点就显示）。
- `lineChanges.ts`：`countLineChanges(before: string, after: string): { added: number; removed: number }` —— 按行比较（最长公共子序列），两边相同返回 0 / 0；任一边超过 5000 行时退回“按行集合差”估算，避免卡住界面。
- `PendingChanges`（无属性，自己轮询 `agentToolService.getCheckpoints()`，间隔 2s，沿用现状）：
  - 没有检查点时不渲染。
  - 有时渲染 `data-testid="pending-changes"`：标题“N 个文件待确认”，右侧“全部撤销”（`rollbackAll()`）与“全部接受”（逐个 `confirmCheckpoint`）；可展开的文件列表，每行：文件名、所在目录（相对工作区）、`+a` / `-r`（读当前内容与 `originalContent` 比较；读不出来就不显示行数）、行尾“撤销”（`rollback(id)`）与“接受”（`confirmCheckpoint(id)`）。
  - 撤销失败：该行保留并显示 `ToolResult.error`。

- [ ] **Step 1: 写失败的测试**
  - `lineChanges.test.ts`：相同文本 → `{0,0}`；`"a\nb\nc"` → `"a\nx\nc\nd"` 为 `{added: 2, removed: 1}`；空 → 三行为 `{3,0}`；末尾换行差异不算一行改动。
  - `PendingChanges.test.tsx`（mock `agentToolService` 与 `window.mindcode.fs.readFile`）：无检查点不渲染；两个检查点显示“2 个文件待确认”和各自的 `+ / -`；读文件失败的那一行没有行数但有文件名；点“接受”只确认那一个；点“撤销”调用 `rollback(id)`，返回 `{success:false,error:"回滚写入失败"}` 时该行仍在并显示这句话；“全部撤销”调用 `rollbackAll`。
  - `AIPanel.test.tsx`（mock `UnifiedChatView`、`ConversationList`、`PendingChanges`）：标题显示当前对话标题；点标题 `aria-expanded` 变 `true`；四个按钮的 `title` 齐全且都是 `button`；“更多操作”里点“重命名”→ 输入新标题回车 → `renameConversation` 被以 `(当前 id, "新标题")` 调用；Esc 不调用；“清空对话”“删除对话”各调用对应方法；容器里没有图标字形（`iconGlyphs`）；没有内联 `style` 带颜色的元素（`container.querySelectorAll('[style*="color"], [style*="background"]')` 为空）。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现；`AIPanel.css` 重写，只用变量；删掉 `ai-panel.css` 里 `.ai-ctx-*` 的旧规则。
- [ ] **Step 4:** 运行，期望通过；`npm test` 全过。
- [ ] **Step 5:** 提交 `feat(ai): 面板头显示对话标题与更多操作，待确认的文件修改做成汇总卡片`。

### Task 3: 空状态

**Files:**
- Modify: `src/renderer/components/AIPanel/EmptyState.tsx`、`EmptyState.css`、`UnifiedChatView.tsx`（只改 `<EmptyState>` 的属性与 `.unified-messages` 的空态类名）
- Create: `src/test/unit/components/EmptyState.test.tsx`

**Interfaces:**
- `EmptyState: React.FC<{ mode: AIMode; onPick: (prompt: string) => void }>`。
- 结构：`.empty-state`（贴着消息区底部，左对齐）→ 28px 的 `MindCodeLogo` + 一句引导语 + 建议列表（`button.empty-state-suggestion`，左侧 14px 线性图标）。没有模型自我介绍、没有卡片网格、没有快捷键说明行。
- 引导语与建议随模式变化（点击以 `prompt` 调用 `onPick`）：
  - Ask：引导“想了解这个项目的什么？”；建议“解释当前文件在做什么”“找出这段代码里可能的问题”“这个项目的入口在哪里”。
  - Agent：引导“交给 Agent 做什么？”；建议“给当前文件补上单元测试”“按报错信息定位并修复问题”“把这个函数重构得更易读”。
  - Plan：引导“要规划哪件事？”；建议“为这个功能拆出实施步骤”“评估这次改动会影响哪些文件”。
  - Debug：引导“哪里出了问题？”；建议“分析这段报错的原因”“帮我给这段逻辑加上诊断日志”。
- `UnifiedChatView`：`onPick` 把文字写进输入框并聚焦 `textarea`（不直接发送）。

- [ ] **Step 1: 写失败的测试**：四种模式下引导语与建议条数（3 / 3 / 2 / 2）；点击第一条以其文字调用 `onPick`；建议是 `button`；容器文字里没有 `Hi, I'm`、没有图标字形；没有 `.empty-state-action-card`。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** 运行，期望通过。
- [ ] **Step 5:** 提交 `feat(ai): 空状态改为贴近输入框的一行引导与可点击的建议`。

### Task 4: 输入框抽取为 ChatComposer 与 ModeSelector

**Files:**
- Rewrite: `src/renderer/components/AIPanel/ChatComposer.tsx`、`ChatComposer.css`、`ModeSelector.tsx`、`ModeSelector.css`
- Modify: `src/renderer/components/AIPanel/UnifiedChatView.tsx`（删掉内联的输入区、模式下拉、`MODE_OPTIONS`）、`UnifiedChatView.css`、`src/renderer/styles/ai-panel.css`（删 `.ai-composer*`、`.ai-mode-*` 旧规则）、`src/renderer/components/AIPanel/index.ts`（如导出签名变化）
- Create: `src/renderer/components/AIPanel/hooks/useImageAttachments.ts`、`src/test/unit/components/ChatComposer.test.tsx`、`src/test/unit/components/ModeSelector.test.tsx`、`src/test/unit/hooks/useImageAttachments.test.ts`

**Interfaces:**
- `ModeSelector: React.FC<{ mode: AIMode; onChange: (mode: AIMode) => void; disabled?: boolean }>` —— `.ai-mode-dropdown` > `button.ai-mode-trigger`（图标 + `.ai-mode-trigger-label` + 小箭头，`aria-haspopup="menu"`、`aria-expanded`）；打开后 `.ai-mode-menu[role="menu"]`，每项 `button.ai-mode-option[role="menuitemradio"]`（图标、`.ai-mode-option-label`、当前项带 `McIcons.Check`、`aria-checked`）。点外面或按 Esc 关闭。数据来自 Task 1 的 `MODE_OPTIONS`。
- `useImageAttachments(model: string)`（从 `UnifiedChatView` 搬出，行为不变）：返回 `{ images, supportsVision, addFiles(files: File[]): void, removeImage(id), undo(): boolean, clear(): void }`。`addFiles` 只收 `image/*`；模型不支持图片时不添加，并调用 `window.mindcode.dialog.showMessageBox` 提示“当前模型暂不支持图片输入”。`clear` 释放 Blob URL。
- `ChatComposer`（属性由 `UnifiedChatView` 传入：`input`、`textareaRef`、`onInputChange`、`onKeyDown`、`onSend`、`onStop`、`isLoading`、`contexts`、`onRemoveContext`、`attachments`（上面 hook 的返回值）、`onOpenPicker`、`mode`、`onModeChange`、`model`、`onModelChange`、`modelWhitelist`、`queueCount`、`onClearQueue`、`isResizing`）。DOM：
  ```
  .ai-composer                      外层留白，不画边框
    QueueIndicator
    .ai-composer-surface            唯一的表面（底色、1px 边、圆角 10px、focus-within 光环）
      .ai-composer-top              @ 按钮 + 上下文药丸 + 图片缩略图（.ai-composer-img）
      .ai-composer-input > textarea 透明、无边框
      .ai-composer-footer           左：ModeSelector、ModelPicker；右：附件按钮、发送 / 停止
  ```
  - `@` 按钮：`data-testid="composer-context"`，`title="添加上下文 (@)"`，点击调用 `onOpenPicker`。
  - 附件按钮：`data-testid="composer-attach"`，点击打开隐藏的 `<input type="file" accept="image/*" multiple>`，选中的文件交给 `attachments.addFiles`；`supportsVision` 为假时 `disabled`、`title="当前模型暂不支持图片输入"`，否则 `title="添加图片"`。
  - 粘贴（`onPaste`）与拖入（`onDrop`）图片同样交给 `attachments.addFiles`。
  - 发送：`button.ai-composer-send`（`McIcons.ArrowUp`，没有内容且没有图片时 `disabled`，`title` 为 `发送 (Enter)`）；生成中换成 `button.ai-composer-stop`（`McIcons.Stop`，`title="停止 (Esc)"`）。
  - 占位文字：生成中“继续输入，回复结束后发送”，否则“问点什么，@ 引用文件”。
  - 撤销图片（原 Ctrl+Z 逻辑）保留，改为 `Mod+Z`（`metaKey || ctrlKey`）。

- [ ] **Step 1: 写失败的测试**
  - `ModeSelector.test.tsx`：触发器显示当前模式；点击后四项，标签 `Agent / Plan / Debug / Ask`；点 `Plan` 以 `"plan"` 调用 `onChange` 并关闭；Esc 关闭；菜单里没有 `Ctrl+I`；没有图标字形。
  - `useImageAttachments.test.ts`：支持图片的模型 `addFiles([png])` 后 `images` 有 1 项；非图片文件被忽略；不支持图片的模型 `addFiles` 后 `images` 为空且 `showMessageBox` 收到含“当前模型暂不支持图片输入”的消息；`removeImage` 后 `undo()` 恢复。
  - `ChatComposer.test.tsx`：`.ai-composer` 里只有一个 `.ai-composer-surface`，`textarea` 在 `.ai-composer-input` 里；有上下文时药丸出现在 `.ai-composer-top`；点 `composer-context` 调用 `onOpenPicker`；`supportsVision=false` 时 `composer-attach` 为 `disabled` 且 `title` 为“当前模型暂不支持图片输入”；选文件调用 `addFiles`；粘贴图片调用 `addFiles`、粘贴纯文本不调用；拖入图片调用 `addFiles`；输入为空时发送按钮 `disabled`，有图片时可用；`isLoading` 时出现 `.ai-composer-stop`、没有 `.ai-composer-send`，点击调用 `onStop`；没有图标字形。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现；`UnifiedChatView` 改为渲染 `<ChatComposer …/>`；删旧规则。
- [ ] **Step 4:** `npm test` 全过（`App.test.tsx`、`ModelPicker.test.tsx` 若依赖旧结构，按新结构更新断言，不放宽）。
- [ ] **Step 5:** 提交 `refactor(ai): 输入框抽成 ChatComposer 与 ModeSelector，只留一层表面；附件按钮跟随模型的图片能力`。

### Task 5: 对话流——用户消息、助手消息、报错块、计划卡片

**Files:**
- Create: `src/renderer/components/AIPanel/UserMessageBlock.tsx`、`src/test/unit/components/UserMessageBlock.test.tsx`、`src/test/unit/components/AssistantMessage.test.tsx`
- Modify: `src/renderer/components/AIPanel/UnifiedChatView.tsx`（用户消息改用新组件；“回到底部”按钮去字形）、`UnifiedChatView.css`、`AssistantMessage.tsx`、`AssistantMessage.css`、`MessageActions.css`、`CopyMenu.tsx/.css`、`MessageContextMenu.tsx/.css`、`CopyFeedback.tsx/.css`、`TypingIndicator.css`（去字形，颜色走变量）、`src/renderer/components/AIPanel/hooks/useChatEngine.ts`（两处 `addMessage({ role: "user", … })` 增加 `contexts`）

**Interfaces:**
- `useChatEngine`：直接发送时 `contexts: contexts.length > 0 ? contexts.map(({ id, type, label, data }) => ({ id, type, label, data: { path: data.path } })) : undefined`（只存类型、名称、路径，不存内容）；队列消息用 `nextMsg.contexts` 同样处理。
- `UserMessageBlock: React.FC<{ message: Message; renderImage: (img: ImageAttachment) => React.ReactNode }>`：根元素 `.unified-msg.unified-msg-user`；有 `message.contexts` 时在正文块**上方**渲染 `.unified-msg-refs`（每个是带 `contextIcon` 的小标签 `.unified-msg-ref`，`title` 为路径）；正文块 `.unified-msg-body`（唯一带底色与边框的一层）里是图片与 `MarkdownRenderer`。没有 `You` 标签。
- `AssistantMessage`：去掉 `.message-role-label`；`.message-card` 不再有边框与底色；`hasError` 时正文换成 `.message-error`（`role="alert"`，底色 `--mc-danger-bg`、1px 细边、左侧 `McIcons.Warning`，文字去掉开头的 `错误:` / `Error:`；主进程给出的 `【供应商 · 模型】原因` 和拒答说明都走这条路径，原样显示）；`wasInterrupted` 时正文后显示一行 `.message-interrupted`“已停止”（并从正文里去掉 `[已停止]`）；计划卡片 `.message-plan` 的 📋 与 ○ 换成 `McIcons.ListChecks` 与 `McIcons.Dot`，“+N 更多任务”改“还有 N 项”。键盘复制的 Mac 判断改用 `getPlatform()`。其余逻辑（应用代码、预览、右键菜单、操作栏）不动。
- “回到底部”按钮：`McIcons.ArrowDown` + 可选文字“输出中”。

- [ ] **Step 1: 写失败的测试**
  - `UserMessageBlock.test.tsx`：没有 `contexts`（旧消息）时不渲染 `.unified-msg-refs`、不报错；有两个上下文时渲染两个标签且位于 `.unified-msg-body` 之前；容器文字不含 `You`；只有 `.unified-msg-body` 一层（`.unified-msg-user` 自身没有 `.unified-msg-role` 子元素）。
  - `AssistantMessage.test.tsx`（mock `MarkdownRenderer` 输出纯文本、mock store）：文字不含 `Assistant`、没有 `.message-role-label`；内容 `错误: 【Anthropic 官方 · claude-sonnet-5-5】API Key 无效` 渲染成 `role="alert"`，文字以 `【` 开头；内容含 `[已停止]` 时显示“已停止”且正文不含方括号标记；带 `plan` 时 `.message-plan` 存在、没有图标字形；工具名未知、状态为 `"weird"` 的 `toolCalls` 不报错。
  - `useChatEngine` 的现有测试文件里加一条（若没有现成的测试入口，就在 `src/test/unit/hooks/` 新建最小用例，mock IPC）：带一个文件上下文发送后，store 里最后一条用户消息的 `contexts` 为 `[{ type: "file", label, data: { path } }]`，不含 `content`。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** `npm test` 全过。
- [ ] **Step 5:** 提交 `feat(ai): 对话流去掉角色标签，用户消息单层块并显示引用文件，报错与中断有明确样式`。

### Task 6: 思考与工具调用追踪条

**Files:**
- Modify: `src/renderer/components/AIPanel/ThinkingBlock.tsx`、`ThinkingBlock.css`、`ThinkingUI.tsx`、`ThinkingUI.css`、`ToolBlock.tsx`、`ToolBlock.css`、`WriteFileToolBlock.tsx`、`DiffBlock.tsx`、`DiffBlock.css`
- Create: `src/test/unit/components/ToolBlock.test.tsx`、`src/test/unit/components/ThinkingBlock.test.tsx`

**Interfaces:**
- `ToolBlock`（属性不变）：收起时是一行 `button.tool-block-compact`（`aria-expanded="false"`）：状态标记（成功 `McIcons.Check`、失败 `McIcons.Close`、进行中 CSS 转圈、等待 `McIcons.Dot`）+ `toolIcon(name)` + `toolLabel(name)` + 路径（中间省略）+ 展开箭头。展开后的小标题用中文“参数”“内容”“结果”“错误”；复制按钮用 `McIcons.Copy` / `McIcons.Check`，`title` 为“复制”/“已复制”。字号 11.5px。
- `WriteFileToolBlock`：标题行同样用 `toolIcon("workspace_writeFile")` 与“写入文件”，状态标记同上。
- `ThinkingBlock`：标题行是 `button`（`aria-expanded`），图标 `McIcons.Brain`，文字“思考中”/“思考过程”，展开箭头用 `McIcons.ChevronRight`（展开时旋转）；去掉英文 `collapse / expand` 提示。
- `ThinkingUI`：阶段图标改用 `McIcons`（read → `File`、analyze / search → `Search`、plan → `ListChecks`、edit → `Pencil`、test → `Check`、answer → `Message`）；状态标记同 `ToolBlock`；“Thought / N steps”改“思路 / N 步”。

- [ ] **Step 1: 写失败的测试**
  - `ToolBlock.test.tsx`：`workspace_readFile` 成功 → 文字含“读取文件”与路径，没有图标字形，根是 `button` 且 `aria-expanded="false"`；点击后出现“参数”“结果”；`status="failed"` 且带 `error` → 展开后有“错误”与错误文字；未知工具名 `foo_bar` → 显示 `foo bar`，不报错；未知状态不报错；`workspace_writeFile`（带 `path` 与 `content`）渲染的块里有“写入文件”、没有图标字形。
  - `ThinkingBlock.test.tsx`：`isThinking` 时文字“思考中”；完成后“思考过程”，点击展开 / 收起（`aria-expanded` 变化）；没有图标字形、没有 `expand` / `collapse` 字样。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现；样式只用变量。
- [ ] **Step 4:** `npm test` 全过。
- [ ] **Step 5:** 提交 `feat(ai): 思考与工具调用改成紧凑的可折叠追踪条，图标与文案统一`。

### Task 7: 代码块与 Markdown 配色

**Files:**
- Modify: `src/renderer/components/MarkdownRenderer.tsx`、`src/renderer/styles/markdown.css`
- Create: `src/test/unit/components/MarkdownRenderer.test.tsx`

**Interfaces:**
- `CodeBlock`（`MarkdownRenderer.tsx` 内，属性不变）：头部左侧语言 / 文件名，右侧“应用”（有 `onApply` 时；进行中“应用中…”；完成后头部显示 `McIcons.Check` + “已应用”）与“复制”（点击后“已复制”）；按钮是无底色的小按钮，文字 `--mc-text-secondary`，悬停 `--mc-bg-hover`，“应用”文字用 `--mc-accent`。折叠按钮文案“展开全部 N 行”/“收起”。
- 行号：聊天里的代码块默认不显示——`.code-block` 下 `.line-number { display: none }`；`ToolBlock` 的 `.tool-block-code-preview` 不受影响（它不在 `.code-block` 里）。
- 行内代码 `.inline-code`：底色 `--mc-bg-elevated`、文字 `--mc-text-primary`、圆角 `--mc-radius-sm`，无边框。
- `markdown.css`：链接 `--mc-accent`；引用块左侧 1px `--mc-border-strong`（不用粗色条）；表格细线 `--mc-border-subtle`；提示块（callout）用语义色的 `-bg` 变量加 1px 边；颜色字面量清零。

- [ ] **Step 1: 写失败的测试**（`MarkdownRenderer.test.tsx`）：围栏代码块渲染出 `.code-block`，头部有语言名和“复制”按钮；传了 `onApplyCode` 时有“应用”按钮，点击以 `(代码, 语言)` 调用；没传时没有“应用”；文字里没有 `Accept`、`Copy`、`Applied`；行内代码渲染为 `.inline-code`；`markdown.css` 去注释后不含 `#` 开头的颜色字面量和 `rgb(` / `rgba(`（用 `css-helpers` 读取）。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** `npm test` 全过。
- [ ] **Step 5:** 提交 `feat(ai): 代码块中文化并统一配色，聊天里默认不显示行号，Markdown 样式只用变量`。

### Task 8: 模型选择器、上下文选择器与其余小部件

**Files:**
- Modify: `src/renderer/components/AIPanel/ModelPicker.tsx`、`ModelPicker.css`、`ContextPicker.tsx`、`ContextPicker.css`、`ContextChip.tsx`、`ContextChip.css`、`ConversationList.tsx`、`ConversationList.css`、`ConfirmDialog.tsx`、`QueueIndicator.tsx`、`UnifiedChatView.css`（确认框与队列条的规则）、`src/test/unit/components/ModelPicker.test.tsx`
- Create: `src/test/unit/components/ContextChip.test.tsx`、`src/test/unit/components/ConfirmDialog.test.tsx`

**Interfaces:**
- `ModelInfo`：去掉 `icon: string`，新增 `family: ModelFamily`（来自目录）。`MODELS`、`TOOL_CAPABLE_MODELS` 的其余字段不变。触发器 `.ai-model-trigger`：`ModelGlyph` + `.ai-model-name`（完整型号名，`max-width` 省略，`title` 为完整名）+ 箭头；去掉 `compact` 时只取第一个词的做法（“Claude”分不清是哪个型号）。下拉 `.ai-model-dropdown` 宽 268px，每项 `ModelGlyph` + `.ai-model-option-name` + `.ai-model-option-desc` + 当前项 `McIcons.Check`。
- `ContextPicker`：菜单项与结果项的图标用 `contextIcon(type)`；菜单文案“文件”“当前选区”“目录”“符号”“语义搜索”“网络搜索”“文档”“Git 历史”（左侧保留 `@file` 等关键字作为次要文字）；“🔄 搜索中...” 改为转圈加“搜索中…”。行为不变。
- `ContextChip`：高 20px 的药丸，`contextIcon(item.type)`（12px）+ 名称（省略）+ `button.ai-context-chip-remove`（`McIcons.Close`，`aria-label="移除 <名称>"`）；`locked` 时没有移除按钮。
- `ConversationList`：💬 换 `McIcons.Message`；其余结构不变，样式只用变量，浮层用 `--mc-bg-overlay` 与 `--mc-shadow-overlay`。
- `ConfirmDialog`：标题 `McIcons.Warning` + “确认执行”，工具名用 `toolLabel`，按钮用 `.mc-button` / `.mc-button--primary`；保留 `.unified-confirm-dialog`、`.unified-confirm-actions button`。
- `QueueIndicator`：`McIcons.History` + “N 条消息排队中” + `McIcons.Close` 按钮（`aria-label="清空队列"`）。

- [ ] **Step 1: 写失败的测试**
  - `ModelPicker.test.tsx`（在现有用例上增改）：触发器文字是完整型号名（如 `Claude Sonnet 5.5`），带 `title`；打开后每项有 `svg[data-family]`；没有图标字形；`MODELS` 的每一项有 `family`、没有 `icon`。
  - `ContextChip.test.tsx`：7 种类型都渲染出 `svg`、没有图标字形；点移除调用 `onRemove`；`locked` 时没有按钮；移除按钮的无障碍名称含名称。
  - `ConfirmDialog.test.tsx`：`workspace_writeFile` 显示“写入文件”；两个按钮在 `.unified-confirm-actions` 里，点“确认”“取消”各调用回调；没有图标字形。
- [ ] **Step 2:** 运行，期望失败。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** `npm test` 全过。
- [ ] **Step 5:** 提交 `feat(ai): 模型选择器用几何图形并显示完整型号名，上下文选择器与小部件去字形`。

### Task 9: 删除没人渲染的重复实现，清掉 AI 面板的旧样式

**Files:**
- Delete（先逐个确认除 `AIPanel/index.ts` 的导出和彼此之间外没有任何引用）：`src/renderer/components/AIPanel/` 下的 `ChatView.tsx/.css`、`MessageItem.tsx/.css`、`MessageList.tsx/.css`、`MessageBubble.tsx`、`UserMessage.tsx/.css`、`QuickActions.tsx/.css`、`ActionBar.tsx/.css`，以及只被它们使用的 `ChatHeader.tsx`、`SendButton.tsx/.css`、`MultiFileChanges.tsx/.css`、`DiffPreview.tsx/.css`、`hooks/useMultiFileChanges.ts`（若还有别的使用者就保留并记入台账）。
- Modify: `src/renderer/components/AIPanel/index.ts`（去掉对应导出）、`src/renderer/styles/ai-panel.css`（删掉已无对应 DOM 的规则；剩余规则颜色走变量）、`src/renderer/components/AIPanel/UnifiedChatView.css`。
- Create: `src/test/unit/styles/ai-panel.test.ts`。

**Interfaces:**
- `ai-panel.test.ts`（守卫）：从 `AIPanel.tsx` 出发、沿 JSX 用到的组件能走到的每个 `.tsx`（即真正被渲染的那一组）去掉注释后图标字形为 0；它们各自引入的 `.css`，加上 `styles/ai-panel.css` 与 `styles/markdown.css`，去掉注释后不含颜色字面量（`#rgb` / `#rrggbb` / `rgb(` / `rgba(` / `hsl(`）。

- [ ] **Step 1:** 对每个待删文件运行 `grep -rn "<文件名不带扩展名>" src --include='*.ts' --include='*.tsx'`，把结果记入台账；有外部使用者的不删。
- [ ] **Step 2:** 删除；`npx tsc --noEmit`、`npx tsc -p tsconfig.test.json --noEmit` 无输出。
- [ ] **Step 3:** `ai-panel.css` 里逐条核对选择器在渲染路径上是否还有对应元素（用 Task 10 的走查脚本在真实页面里 `document.querySelector` 验证，查不到且源码里没有这个类名的删掉）。
- [ ] **Step 4:** 写 `ai-panel.test.ts`，运行；它列出的残留逐个清掉直到通过（这一步是前面各任务的兜底，不是把问题留到这里才做）。
- [ ] **Step 5:** `npm test` 全过；`npm run lint` 警告数不升。
- [ ] **Step 6:** 提交 `chore(ai): 删除没人渲染的旧版对话组件与对应样式，加上面板的字形与配色守卫`。

### Task 10: 阶段验收

**Files:**
- Modify: `.superpowers/lab/walk.js`（不入库；同步到证据目录）、`src/test/unit/styles/ratchets.test.ts`、`src/renderer/styles/legacy-bridge.css`（清理不再引用的旧名）

- [ ] **Step 1:** `walk.js` 增加 / 更新探针（都读计算样式或真实 DOM）：
  - 面板：`.ai-panel` 底色等于 `--mc-bg-sidebar`、左边框 1px；`.ai-ctx-bar` 高 34；四个头部按钮 24×24。
  - 输入框：`.ai-composer` 内“有可见边框或不透明底色”的元素只有 `.ai-composer-surface` 一个（药丸、按钮悬停态除外：探针在未悬停时取样，药丸单独列出）；`textarea` 边框 0、底色透明、无阴影；表面圆角 10px；聚焦 `textarea` 后表面边框色变为焦点色。
  - 对话：没有 `.unified-msg-role`、`.message-role-label`；`.unified-msg-user .unified-msg-body` 有底色，`.message-card` 底色透明、边框 0；`.code-block .line-number` 的 `display` 为 `none`；`.ai-panel` 的文字里没有图标字形（页面内用与 `iconGlyphs` 相同的正则）。
  - 模型：下拉宽度在 240–268 之间；切到 GPT 型号后 `[data-testid="composer-attach"]` 为 `disabled` 且 `title` 正确；切回 Claude 恢复。
  - 行为（模拟 AI）：切换四种模式后触发器文字随之变化；发送一条消息得到流式回复；`@` 打开上下文选择器；带上下文发送后用户消息上方出现引用标签；Agent 模式读文件的工具条出现且可展开；报错回复渲染为 `role="alert"`；生成中出现停止按钮，按 Esc 停止。
  - 很长的内容：发送一条含 300 个连续字符、一段 200 列宽的代码和一个 6 列表格的模拟回复，`.ai-panel` 的 `scrollWidth <= clientWidth`。
  - 截图：空状态（四种模式各一张）、对话、Agent 工具调用、报错、模式菜单、模型菜单、上下文选择器、历史列表、更多操作菜单、待确认修改卡片、800 宽、浅色主题下的对话。
- [ ] **Step 2:** 清理映射里不再被引用的旧名；下调两个棘轮基线。
- [ ] **Step 3:** `npm run lint`（0 错误、警告 ≤ 492）、`npm test`、`npm run build`，然后 `APP_ROOT="$PWD" bash .superpowers/lab/go.sh walk phase4`。期望：没有失败步骤；上面每个探针都符合；前三阶段的探针（标题栏、文件树、标签栏、底部面板、各尺寸编辑器 ≥ 380、Monaco 底色）不回退；控制台无新增报错。
- [ ] **Step 4:** 逐张看截图，对照规格 F 检查间距、对齐、密度、残留的旧边框；与 `phase3/` 的同名截图做像素对比，确认 AI 面板以外的区域没有变化。发现问题当场修。
- [ ] **Step 5:** 提交 `chore(ui): 第四阶段验收——下调棘轮基线，清理不再引用的旧变量`。
