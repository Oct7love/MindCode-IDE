/**
 * UnifiedChatView - AI 对话主视图（精简版）
 * 职责: 组件编排，UI 渲染
 * 逻辑已提取至 hooks/useChatEngine, useComposerState, useScrollAnchor
 */
import React, { useState, useCallback, memo } from "react";
import type { ToolCallStatus, ImageAttachment } from "../../stores";
import { useAIStore } from "../../stores";
import { useChatEngine, useComposerState, useImageAttachments, useScrollAnchor } from "./hooks";
import { ConfirmDialog } from "./ConfirmDialog";
import { EmptyState } from "./EmptyState";
import { ContextPicker } from "./ContextPicker";
import { ChatComposer } from "./ChatComposer";
import { ImagePreview } from "./ImagePreview";
import { TOOL_CAPABLE_MODELS } from "./ModelPicker";
import { MarkdownRenderer } from "../MarkdownRenderer";
import { TypingIndicator } from "./TypingIndicator";
import { useCopyFeedback } from "./CopyFeedback";
import { AssistantMessage } from "./AssistantMessage";
import "../../styles/markdown.css";
import "./UnifiedChatView.css";

/** 上下文选择器的最大高度（与 ContextPicker.css 的 max-height 一致）和它与输入框之间的间隙 */
const PICKER_HEIGHT = 320;
const PICKER_GAP = 6;

/** 选择器浮在输入框表面的正上方、左对齐 */
function pickerAnchor(): { x: number; y: number } | undefined {
  const surface = document.querySelector(".ai-composer-surface");
  if (!surface) return undefined;
  const rect = surface.getBoundingClientRect();
  return { x: rect.left, y: Math.max(8, rect.top - PICKER_HEIGHT - PICKER_GAP) };
}

interface UnifiedChatViewProps {
  isResizing?: boolean;
}

export const UnifiedChatView: React.FC<UnifiedChatViewProps> = memo(({ isResizing }) => {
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
  const [pickerPos, setPickerPos] = useState<{ x: number; y: number } | undefined>();
  const [pendingConfirm, setPendingConfirm] = useState<{
    call: ToolCallStatus;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const attachments = useImageAttachments(model);
  const { images } = attachments;

  const conversation = getCurrentConversation();
  const messages = conversation?.messages || [];

  // 核心引擎
  const {
    handleSend: engineSend,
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
    onPickerOpen: () => setPickerPos(pickerAnchor()),
    isLoading,
  });

  // 包装发送函数，支持只有图片的发送
  const handleSend = useCallback(() => {
    if (input.trim() || images.length > 0) {
      engineSend(input, images);
      setInput("");
      attachments.clear();
    }
  }, [input, images, engineSend, setInput, attachments]);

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

  const handleConfirm = useCallback(
    (ok: boolean) => {
      pendingConfirm?.resolve(ok);
      setPendingConfirm(null);
    },
    [pendingConfirm],
  );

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

  return (
    <div className="unified-chat-view">
      {/* === 消息滚动区 === */}
      <div className="unified-messages" role="log" ref={containerRef}>
        {displayMessages.length <= 1 && (
          <EmptyState
            mode={mode}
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
              thinkingText={msg.isStreaming ? thinkingText : undefined}
              isThinking={msg.isStreaming ? isThinking : false}
              streamingThinkingUI={
                msg.isStreaming && useThinkingUIMode ? thinkingUIData || undefined : undefined
              }
              thinkingUIStartTime={
                msg.isStreaming && useThinkingUIMode ? thinkingUIStartTime : undefined
              }
              onCopy={(content) => copy(content, "消息已复制")}
              onCopyTool={handleCopyTool}
              onCopySuccess={(format) => copy(msg.content, `${format} 已复制`)}
            />
          ) : (
            <div key={msg.id} className="unified-msg unified-msg-user">
              <div className="unified-msg-role">You</div>
              <div className="unified-msg-body">
                {msg.images && msg.images.length > 0 && (
                  <div className="unified-msg-images">
                    {msg.images.map((img: ImageAttachment) => (
                      <div key={img.id} className="unified-msg-image">
                        <ImagePreview
                          src={img.data}
                          blobUrl={img.blobUrl}
                          alt={img.name || "图片"}
                        />
                      </div>
                    ))}
                  </div>
                )}
                <div className="unified-msg-content">
                  <MarkdownRenderer content={msg.content} />
                </div>
              </div>
            </div>
          ),
        )}
        {isLoading && !streamingText && !thinkingText && (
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
            ↓ {isLoading && <span>输出中</span>}
          </button>
        )}
      </div>

      <ChatComposer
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
        modelWhitelist={mode === "agent" ? TOOL_CAPABLE_MODELS : undefined}
        queueCount={messageQueue.length}
        onClearQueue={clearMessageQueue}
        isResizing={isResizing}
      />

      <ContextPicker
        isOpen={showPicker}
        onClose={closePicker}
        position={pickerPos}
        inputRef={textareaRef}
      />
      {pendingConfirm && (
        <ConfirmDialog
          call={pendingConfirm.call}
          onConfirm={() => handleConfirm(true)}
          onCancel={() => handleConfirm(false)}
        />
      )}
      {FeedbackComponent}
    </div>
  );
});

UnifiedChatView.displayName = "UnifiedChatView";
