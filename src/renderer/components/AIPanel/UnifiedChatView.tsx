/**
 * UnifiedChatView - AI 对话主视图（精简版）
 * 职责: 组件编排，UI 渲染
 * 逻辑已提取至 hooks/useChatEngine, useComposerState, useScrollAnchor
 */
import React, { useState, useCallback, useMemo, memo } from "react";
import type { ToolCallStatus } from "../../stores";
import { useAIStore, useFileStore } from "../../stores";
import { useChatEngine, useComposerState, useImageAttachments, useScrollAnchor } from "./hooks";
import { EmptyState } from "./EmptyState";
import { ContextPicker } from "./ContextPicker";
import { ChatComposer } from "./ChatComposer";
import { UserMessageBlock } from "./UserMessageBlock";
import { useProviderStore, manageProviders, optionFor } from "../../stores/useProviderStore";
import { McIcons } from "../McIcons";
import { TypingIndicator } from "./TypingIndicator";
import { useCopyFeedback } from "./CopyFeedback";
import { AssistantMessage } from "./AssistantMessage";
import type { WriteApproval } from "../../services/agentToolService";
import { ApprovalSession } from "../../services/approvalSession";
import { TransferCard } from "./ModeWork";
import { IsolationControl } from "./IsolationControl";
import { PermissionControl } from "./PermissionControl";
import type { TaskPermission } from "../../../shared/agentPermissions";
import { modeLabel, transferIssue, type Transfer, type Proposal } from "./modeTransfer";
import { sameRefs } from "./replyText";
import type { ToolConfirm } from "./ToolConfirmCard";
import "../../styles/markdown.css";
import "./UnifiedChatView.css";

const manual: TaskPermission = { policy: "manual", files: [] };

/** 上下文选择器与输入框之间的间隙 */
const PICKER_GAP = 6;

/** 选择器浮在输入框表面的正上方、左对齐。按下沿定位：列表不满最大高度时也贴着输入框，中间不留空 */
function pickerAnchor(): { x: number; bottom: number } | undefined {
  const surface = document.querySelector(".ai-composer-surface");
  if (!surface) return undefined;
  const rect = surface.getBoundingClientRect();
  return { x: rect.left, bottom: window.innerHeight - rect.top + PICKER_GAP };
}

interface UnifiedChatViewProps {
  onOpenFolder?: () => void;
  isResizing?: boolean;
}

export const UnifiedChatView: React.FC<UnifiedChatViewProps> = memo((props) => {
  const { isResizing, onOpenFolder } = props;
  const {
    mode,
    modelByMode,
    setMode,
    model,
    setModel,
    getCurrentConversation,
    contexts,
    removeContext,
    createConversation: _createConversation,
  } = useAIStore();
  const project = useFileStore((s) => s.workspaceRoot);
  const hasWorkspace = Boolean(project);
  const [pending, setPending] = useState<Transfer | null>(null);
  const [notice, setNotice] = useState("");
  const [reselectPath, setReselectPath] = useState("");
  const sending = React.useRef(false);
  const [pickerPos, setPickerPos] = useState<{ x: number; bottom: number } | undefined>();
  const [pendingConfirm, setPendingConfirm] = useState<{
    call: ToolCallStatus;
    resolve: (ok: boolean | WriteApproval) => void;
  } | null>(null);
  const attachments = useImageAttachments(model);
  const { images } = attachments;
  const { rows, options, loaded, error } = useProviderStore();
  const current = options.find((m) => m.id === model);
  const tools = options.filter((m) => m.toolCapable);
  const needTool = mode === "agent" && !tools.length && options.length > 0;
  const blocked =
    !!pending ||
    !current ||
    (mode === "agent" && !current.toolCapable) ||
    (!current.vision && images.length > 0);
  const stale = loaded && !current && model.includes("::");
  const oldProvider = stale ? rows.find((p) => p.id === model.split("::")[0]) : undefined;
  function composerHint(): string {
    if (error) return error;
    if (!loaded) return "";
    if (stale) {
      const reason = oldProvider?.enabled ? "供应商配置或模型已变更" : "原供应商已停用或移除";
      return reason + (options.length && !needTool ? "，请重新选择模型" : "，请配置可用模型");
    }
    if (rows.length && !options.length) return "请启用供应商并勾选模型";
    if (needTool) return "Agent 需要支持工具的模型";
    if (images.length && current?.family === "deepseek" && current.toolCapable && !current.vision) {
      const flash = options.find(
        (m) => m.providerId === current.providerId && m.family === "deepseek" && m.vision,
      );
      const suggestion = flash ? "切换到 " + flash.name : "选择支持图片的模型";
      return "当前模型不支持图片，请移除图片或" + suggestion;
    }
    if (current && !current.vision && images.length) return "请移除图片或切换到支持图片的模型";
    if (current && !current.toolCapable) return "当前模型不能使用工具，仅依据对话内容回答";
    return "";
  }
  const hint = composerHint();

  const conversation = getCurrentConversation();
  const activePath = useFileStore((s) => s.getActiveFile()?.path);
  const [permission, setPermission] = useState(manual);
  const agent = options.find((o) => o.id === modelByMode.agent);
  React.useEffect(() => {
    setPermission(manual);
    setReselectPath("");
  }, [conversation?.id, project, modelByMode.agent, agent?.toolCapable, model, mode]);
  const messages = conversation?.messages || [];

  // 核心引擎
  const {
    handleSend: engineSend,
    handleRetry,
    handleStop,
    isLoading,
    streamingText,
    thinkingText,
    isThinking,
    messageQueue,
    clearMessageQueue,
    // Thinking UI 相关
    thinkingUIData,
    thinkingUIStartTime,
    useThinkingUIMode,
  } = useChatEngine({
    onPendingConfirm: setPendingConfirm,
    onTestInvalid: (reason, path) => {
      setPendingConfirm(null);
      setNotice(reason);
      setReselectPath(path);
      setPermission({ policy: permission.policy, files: [] });
    },
  });

  const stop = (): void => {
    setPermission(manual);
    handleStop();
  };
  // 输入框状态
  const {
    input,
    setInput,
    textareaRef,
    showPicker,
    closePicker,
    setShowPicker,
    handleKeyDown,
    handleInputChange,
    handleSend: _originalHandleSend,
  } = useComposerState({
    onSend: (text) => submit(text),
    onStop: stop,
    canMention: hasWorkspace,
    onPickerOpen: () => setPickerPos(pickerAnchor()),
    isLoading,
    // 排队的消息不带图片：生成中附了图片时回车不排队，图片和文字都留在输入框里
    canSend: !blocked && !(isLoading && images.length > 0),
  });

  const confirming = React.useRef<ApprovalSession | undefined>(undefined);
  React.useEffect(
    () => () => {
      confirming.current?.cancel();
      confirming.current = undefined;
    },
    [conversation?.id, project, model, mode, permission, input, images, contexts],
  );
  async function preflight(text: string): Promise<void> {
    if (!project || !conversation || mode !== "agent" || confirming.current) return;
    if (images.length || contexts.length || !text.trim() || isLoading || messageQueue.length) {
      setNotice("本次授权仅支持单条文字任务，请移除图片和引用，等待已有任务结束。");
      return;
    }
    const session = new ApprovalSession({
      ...permission,
      root: project,
      conversation: conversation.id,
      message: crypto.randomUUID(),
      mode,
      target: model,
      intent: text.trim(),
    });
    confirming.current = session;
    const issue = await session.beginSelection();
    if (confirming.current !== session) return;
    confirming.current = undefined;
    const state = useAIStore.getState();
    if (
      issue ||
      state.activeConversationId !== conversation.id ||
      state.model !== model ||
      state.mode !== mode ||
      !optionFor(model)?.toolCapable ||
      state.isLoading ||
      state.messageQueue.length ||
      useFileStore.getState().workspaceRoot !== project
    ) {
      session.cancel();
      setPermission({ policy: permission.policy, files: [] });
      setNotice(issue || "任务已变化，未发送，请重新选择测试。");
      textareaRef.current?.focus();
      return;
    }
    void engineSend(text, undefined, undefined, undefined, permission, session);
    setInput("");
    setPermission({ policy: permission.policy, files: [] });
  }
  function submit(text: string): boolean {
    setNotice("");
    setReselectPath("");
    if (permission.test?.rehearsal || permission.test?.autoRun) {
      void preflight(text);
      return false;
    }
    void engineSend(text, images, undefined, undefined, permission);
    setPermission({ policy: permission.policy, files: [] });
    attachments.clear();
    return true;
  }

  const opened = useFileStore((s) => s.openFiles);
  const iso =
    project &&
    current?.toolCapable &&
    conversation &&
    (mode === "agent" || mode === "debug") &&
    !isLoading ? (
      <IsolationControl
        key={[conversation.id, project, mode, model, pending?.sourceId].join("|")}
        root={project}
        target={model}
        mode={mode}
        conversation={conversation.id}
        account={current.provider + " · " + current.name}
        automatic={mode === "agent" && permission.policy === "review"}
        candidates={
          pending
            ? (pending.files ?? [])
            : [...(activePath ? [activePath] : []), ...(opened ?? []).map((f) => f.path)]
        }
        retryPath={reselectPath || undefined}
        selected={permission.test}
        select={(test) => {
          setReselectPath("");
          setNotice("");
          setPermission((prev) => ({ ...prev, test }));
        }}
        transfer={!!pending}
        hasWrites={permission.files.length > 0}
      />
    ) : null;
  const plans = messages.filter((m) => m.plan);
  const currentPlan = plans.at(-1);
  const running = messages.at(-1)?.mode;

  const issue = pending
    ? transferIssue(messages, pending.sourceId, project, agent) ||
      (agent?.id !== pending.target || mode !== "agent" ? "目标已变化，请取消后重新选择" : "")
    : "";
  const prepare = (sourceId: string, proposal: Proposal): void => {
    const why = transferIssue(messages, sourceId, project, agent);
    if (why || !agent || !conversation) {
      setNotice(why);
      return;
    }
    setNotice("");
    setPermission(manual);
    setPending({
      ...proposal,
      sourceId,
      conversationId: conversation.id,
      from: pending?.from ?? mode,
      target: agent.id,
    });
    setMode("agent");
  };
  const cancelTransfer = (): void => {
    setPermission(manual);
    if (pending) setMode(pending.from);
    setPending(null);
    setNotice("");
    textareaRef.current?.focus();
  };
  React.useEffect(() => {
    setNotice("");
    setPending(null);
  }, [conversation?.id]);
  const sendTransfer = (): void => {
    const state = useAIStore.getState();
    if (
      !pending ||
      !pending.text.trim() ||
      sending.current ||
      issue ||
      state.isLoading ||
      state.messageQueue.length ||
      state.activeConversationId !== pending.conversationId ||
      state.model !== pending.target ||
      state.mode !== "agent" ||
      transferIssue(
        state.getCurrentConversation()?.messages ?? [],
        pending.sourceId,
        useFileStore.getState().workspaceRoot,
        optionFor(pending.target),
      )
    )
      return;
    sending.current = true;
    setPermission(manual);
    setPending(null);
    // 交接摘要自己是一条完整消息，绝不取输入框里待发送的引用、图片或文字。
    const text = pending.selectedSteps
      ? pending.text
      : "请核对并执行以下建议，修改文件或运行命令前请确认。\n" + pending.text.trim();
    void engineSend(
      text,
      undefined,
      undefined,
      {
        mode: "agent",
        target: pending.target,
        contexts: [],
      },
      permission,
    ).finally(() => {
      sending.current = false;
    });
  };
  const changeMode = (value: typeof mode): void => {
    setNotice("");
    setPending(null);
    if (pending) setPermission(manual);
    setMode(value);
  };

  // 包装发送函数，支持只有图片的发送
  const handleSend = (): void => {
    if (!blocked && (input.trim() || images.length > 0) && submit(input)) setInput("");
  };

  // 点 @ 按钮：选择器浮在输入框上方（和键入 @ 时的位置一致），不占用面板里的位置
  const togglePicker = useCallback((): void => {
    if (showPicker) {
      closePicker();
      return;
    }
    setPickerPos(pickerAnchor());
    setShowPicker(true);
  }, [showPicker, closePicker, setShowPicker]);

  // 滚动锚定（智能版：用户滚动时不强制回底部）
  const { messagesEndRef, containerRef, showScrollToBottom, scrollToBottom } = useScrollAnchor({
    dependencies: [messages, streamingText, thinkingText],
    threshold: 150,
  });

  // 复制功能
  const { copy, FeedbackComponent } = useCopyFeedback();
  const handleCopyTool = useCallback((content: string) => copy(content, "工具数据已复制"), [copy]);

  const confirm = useMemo((): ToolConfirm | undefined => {
    if (!pendingConfirm) return undefined;
    const answer = (ok: boolean) => (approval?: WriteApproval) => {
      setPendingConfirm(null);
      pendingConfirm.resolve(ok ? (approval ?? true) : false);
    };
    return { callId: pendingConfirm.call.id, onAllow: answer(true), onReject: answer(false) };
  }, [pendingConfirm]);

  const displayMessages = messages.map((msg, idx) => ({
    ...msg,
    content:
      idx === messages.length - 1 && msg.role === "assistant" && isLoading && streamingText
        ? streamingText
        : msg.content,
    // isStreaming 需要考虑 thinkingText 和 thinkingUIData，因为思考阶段 streamingText 可能为空
    isStreaming:
      idx === messages.length - 1 &&
      msg.role === "assistant" &&
      isLoading &&
      (!!streamingText || !!thinkingText || !!thinkingUIData),
  }));

  /** 上一条用户消息引用了什么；相同就不重复显示 */
  const repeatsRefs = (index: number): boolean => {
    const previous = messages
      .slice(0, index)
      .filter((m) => m.role === "user")
      .at(-1);
    return Boolean(previous) && sameRefs(previous?.contexts, messages[index].contexts);
  };

  return (
    <div className="unified-chat-view">
      {/* === 消息滚动区 === */}
      <div className="unified-messages" role="log" ref={containerRef}>
        {displayMessages.length <= 1 && (
          <EmptyState
            onOpenFolder={onOpenFolder}
            mode={mode}
            hasWorkspace={hasWorkspace}
            onPick={(prompt) => {
              setInput(prompt);
              textareaRef.current?.focus();
            }}
          />
        )}
        {displayMessages.slice(1).map((msg, idx) =>
          msg.role === "assistant" ? (
            <AssistantMessage
              key={msg.id}
              message={msg}
              currentPlan={msg.id === currentPlan?.id}
              revised={plans.length > 1}
              onSelectionChange={
                pending
                  ? () => {
                      setPermission(manual);
                      setMode(pending.from);
                      setPending(null);
                      setNotice("任务选择已变化，请重新交给 Agent");
                    }
                  : undefined
              }
              updateFailed={
                msg.id === currentPlan?.id &&
                messages
                  .slice(idx + 2)
                  .some(
                    (m) =>
                      m.mode === "plan" &&
                      (m.planIssue || m.isError || m.streamError || m.content.endsWith("[已停止]")),
                  )
              }
              onRevise={() => {
                changeMode("plan");
                setNotice("请在输入框补充要求，发送后更新计划");
                textareaRef.current?.focus();
              }}
              onPrepare={
                hasWorkspace && (msg.id === currentPlan?.id || idx === displayMessages.length - 2)
                  ? (p) => prepare(msg.id, p)
                  : undefined
              }
              isLast={idx === displayMessages.length - 2}
              isGenerating={isLoading && idx === displayMessages.length - 2}
              confirm={idx === displayMessages.length - 2 ? confirm : undefined}
              thinkingText={msg.isStreaming ? thinkingText : undefined}
              isThinking={msg.isStreaming ? isThinking : false}
              streamingThinkingUI={
                msg.isStreaming && useThinkingUIMode ? thinkingUIData || undefined : undefined
              }
              thinkingUIStartTime={
                msg.isStreaming && useThinkingUIMode ? thinkingUIStartTime : undefined
              }
              onCopy={(content) => copy(content, "消息已复制")}
              onRetry={
                !isLoading &&
                !pending &&
                (msg.project === undefined || msg.project === project) &&
                idx === displayMessages.length - 2 &&
                (!loaded || !!optionFor(displayMessages[idx]?.target ?? ""))
                  ? handleRetry
                  : undefined
              }
              onConfigure={() =>
                manageProviders(optionFor(displayMessages[idx]?.target ?? "")?.providerId)
              }
              onCopyTool={handleCopyTool}
              onCopySuccess={(format) => copy(msg.content, `${format} 已复制`)}
            />
          ) : (
            // 这里的 idx 从第二条消息数起
            <UserMessageBlock key={msg.id} message={msg} hideRefs={repeatsRefs(idx + 1)} />
          ),
        )}
        {isLoading && !confirm && !streamingText && !thinkingText && (
          <div className="unified-loading-wrapper">
            <TypingIndicator variant="dots" size="md" />
          </div>
        )}
        <div ref={messagesEndRef} />
        {showScrollToBottom && (
          <button
            className="scroll-to-bottom-btn"
            onClick={() => scrollToBottom()}
            aria-label="回到底部"
          >
            <McIcons.ArrowDown size={13} />
            {isLoading && <span>输出中</span>}
          </button>
        )}
      </div>

      {isLoading && running && (
        <div className="mode-alert" role="status">
          {modeLabel[running]} {confirm ? "等待你确认" : "正在执行"}
          {running !== mode && " · 下一条使用 " + modeLabel[mode]}
          {running === "agent" && messages.at(-1)?.approvalMode === "review" && (
            <span>
              {" "}
              · 帮我批准{" "}
              <button type="button" className="permission-link" onClick={stop}>
                停止并收回
              </button>
            </span>
          )}
        </div>
      )}
      {notice && (
        <div className="mode-alert" role="status">
          {notice}
        </div>
      )}
      {pending && (
        <TransferCard
          draft={pending}
          permission={
            permission.policy === "manual"
              ? "由我确认"
              : permission.files.length
                ? "帮我批准 · " + permission.files.join("、")
                : "帮我批准 · 未选文件，仍需确认"
          }
          onEdit={(text) => {
            setPermission(manual);
            setPending({ ...pending, text });
          }}
          issue={issue}
          busy={isLoading || !!messageQueue.length}
          name={agent?.id === pending.target ? agent.provider + " · " + agent.name : "请选择模型"}
          hasDraft={!!(input || contexts.length || images.length)}
          onCancel={cancelTransfer}
          onSend={sendTransfer}
        />
      )}
      {hint && (
        <div
          className={stale ? "ai-composer-notice is-warning" : "ai-composer-notice"}
          role="status"
        >
          {stale && <McIcons.Warning size={15} />}
          {hint}{" "}
          {needTool && (
            <button className="mc-filter" onClick={() => changeMode("chat")}>
              切到 Ask
            </button>
          )}
        </div>
      )}
      <ChatComposer
        blocked={blocked}
        hasWorkspace={hasWorkspace}
        input={input}
        textareaRef={textareaRef}
        onInputChange={handleInputChange}
        onKeyDown={handleKeyDown}
        onSend={handleSend}
        onStop={stop}
        permissionControl={
          mode === "agent" && !isLoading ? (
            <PermissionControl
              key={(conversation?.id ?? "") + (pending?.sourceId ?? "")}
              root={project}
              value={permission}
              change={setPermission}
              candidates={
                pending
                  ? (pending.files ?? [])
                  : [activePath, ...contexts.map((c) => c.data.path)].filter(
                      (v): v is string => !!v,
                    )
              }
              account={agent?.toolCapable ? agent.provider + " · " + agent.name : ""}
            >
              {iso}
            </PermissionControl>
          ) : iso ? (
            <div className="permission-row">{iso}</div>
          ) : undefined
        }
        isLoading={isLoading}
        contexts={contexts}
        onRemoveContext={removeContext}
        attachments={attachments}
        onOpenPicker={togglePicker}
        mode={mode}
        onModeChange={changeMode}
        model={model}
        onModelChange={setModel}
        modelWhitelist={mode === "agent" ? tools.map((m) => m.id) : undefined}
        queueCount={messageQueue.length}
        onClearQueue={clearMessageQueue}
        isResizing={isResizing}
      />

      <ContextPicker
        isOpen={showPicker && hasWorkspace}
        onClose={closePicker}
        position={pickerPos}
        inputRef={textareaRef}
      />
      {FeedbackComponent}
    </div>
  );
});

UnifiedChatView.displayName = "UnifiedChatView";
