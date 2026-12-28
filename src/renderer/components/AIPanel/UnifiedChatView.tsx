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
import { sameRefs } from "./replyText";
import type { ToolConfirm } from "./ToolConfirmCard";
import "../../styles/markdown.css";
import "./UnifiedChatView.css";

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
    setMode,
    model,
    setModel,
    getCurrentConversation,
    contexts,
    removeContext,
    createConversation: _createConversation,
  } = useAIStore();
  const hasWorkspace = useFileStore((state) => Boolean(state.workspaceRoot));
  const [pickerPos, setPickerPos] = useState<{ x: number; bottom: number } | undefined>();
  const [pendingConfirm, setPendingConfirm] = useState<{
    call: ToolCallStatus;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const attachments = useImageAttachments(model);
  const { images } = attachments;
  const { rows, options, loaded, error } = useProviderStore();
  const current = options.find((m) => m.id === model);
  const tools = options.filter((m) => m.toolCapable);
  const needTool = mode === "agent" && !tools.length && options.length > 0;
  const blocked =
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
    if (current && !current.toolCapable && mode !== "chat") return "当前模型仅支持文字对话";
    return "";
  }
  const hint = composerHint();

  const conversation = getCurrentConversation();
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
  });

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
    onSend: (text) => {
      engineSend(text, images);
      attachments.clear();
    },
    onStop: handleStop,
    canMention: hasWorkspace,
    onPickerOpen: () => setPickerPos(pickerAnchor()),
    isLoading,
    // 排队的消息不带图片：生成中附了图片时回车不排队，图片和文字都留在输入框里
    canSend: !blocked && !(isLoading && images.length > 0),
  });

  // 包装发送函数，支持只有图片的发送
  const handleSend = useCallback(() => {
    if (!blocked && (input.trim() || images.length > 0)) {
      engineSend(input, images);
      setInput("");
      attachments.clear();
    }
  }, [input, images, engineSend, setInput, attachments, blocked]);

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
    const answer = (ok: boolean) => () => {
      setPendingConfirm(null);
      pendingConfirm.resolve(ok);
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

      {hint && (
        <div
          className={stale ? "ai-composer-notice is-warning" : "ai-composer-notice"}
          role="status"
        >
          {stale && <McIcons.Warning size={15} />}
          {hint}{" "}
          {needTool && (
            <button className="mc-filter" onClick={() => setMode("chat")}>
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
        onStop={handleStop}
        isLoading={isLoading}
        contexts={contexts}
        onRemoveContext={removeContext}
        attachments={attachments}
        onOpenPicker={togglePicker}
        mode={mode}
        onModeChange={setMode}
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
