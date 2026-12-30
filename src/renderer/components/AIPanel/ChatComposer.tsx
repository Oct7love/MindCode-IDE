/**
 * ChatComposer - AI 输入框
 *
 * 整个输入区只有一层表面（.ai-composer-surface），里面依次是：
 *   顶部：@ 按钮、已引用的上下文、待发送的图片
 *   中间：输入文字的 textarea（透明、无边框）
 *   底部：模式、模型；附件、发送 / 停止
 * 状态都在外层（UnifiedChatView 的 useComposerState / useImageAttachments），这里只负责呈现。
 */
import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import type { AIMode, ContextItem } from "../../stores";
import { formatShortcut } from "../../utils/platform";
import { McIcons } from "../McIcons";
import { ContextChip } from "./ContextChip";
import { ImagePreview } from "./ImagePreview";
import { ModelPicker } from "./ModelPicker";
import { ModeSelector } from "./ModeSelector";
import { FOCUS_AI_INPUT_EVENT } from "./newConversation";
import { QueueIndicator } from "./QueueIndicator";
import type { ImageAttachments } from "./hooks/useImageAttachments";
import "./ChatComposer.css";

interface ChatComposerProps {
  permissionControl?: React.ReactNode;
  hasWorkspace?: boolean;
  blocked?: boolean;
  input: string;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  onInputChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSend: () => void;
  onStop: () => void;
  isLoading: boolean;
  contexts: ContextItem[];
  onRemoveContext: (id: string) => void;
  attachments: ImageAttachments;
  /** 打开上下文选择器（@） */
  onOpenPicker: () => void;
  mode: AIMode;
  onModeChange: (mode: AIMode) => void;
  model: string;
  onModelChange: (model: string) => void;
  /** 限定可选的模型（Agent 模式只列出支持工具调用的） */
  modelWhitelist?: string[];
  queueCount: number;
  onClearQueue: () => void;
  isResizing?: boolean;
}

const NO_VISION = "当前模型暂不支持图片输入";
/** 排队的消息只带文字（引擎的限制）：生成中附了图片就不排队，等回复结束再发 */
const IMAGES_WAIT = "带图片的消息要等这条回复结束后才能发送";

/** 这次拖放带的是不是文件（图片）。只有带文件时才接管，拖文字照常落进输入框 */
function carriesFiles(e: React.DragEvent): boolean {
  const transfer = e.dataTransfer;
  if (!transfer) return false;
  return Array.from(transfer.types ?? []).includes("Files") || (transfer.files?.length ?? 0) > 0;
}

export const ChatComposer: React.FC<ChatComposerProps> = memo(
  ({
    input,
    textareaRef,
    hasWorkspace = true,
    onInputChange,
    onKeyDown,
    onSend,
    permissionControl,
    onStop,
    isLoading,
    contexts,
    onRemoveContext,
    attachments,
    onOpenPicker,
    mode,
    onModeChange,
    model,
    onModelChange,
    modelWhitelist,
    blocked,
    queueCount,
    onClearQueue,
    isResizing,
  }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const { images, supportsVision, addFiles, removeImage, undo } = attachments;
    const canSend = !blocked && (input.trim().length > 0 || images.length > 0);

    useEffect(() => {
      const focus = (): void => textareaRef.current?.focus();
      window.addEventListener(FOCUS_AI_INPUT_EVENT, focus);
      return () => window.removeEventListener(FOCUS_AI_INPUT_EVENT, focus);
    }, [textareaRef]);

    const handlePaste = useCallback(
      (e: React.ClipboardEvent): void => {
        const files: File[] = [];
        for (const item of Array.from(e.clipboardData?.items ?? [])) {
          if (!item.type.startsWith("image/")) continue;
          const file = item.getAsFile();
          if (file) files.push(file);
        }
        if (files.length === 0) return; // 纯文本照常粘贴
        e.preventDefault();
        addFiles(files);
      },
      [addFiles],
    );

    const handleDrop = useCallback(
      (e: React.DragEvent): void => {
        if (!carriesFiles(e)) return; // 拖进来的是文字：交给输入框自己处理
        e.preventDefault();
        setDragging(false);
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (files.length > 0) addFiles(files);
      },
      [addFiles],
    );

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
        // 撤销键：输入框为空或光标在开头时，先撤销图片的添加 / 移除
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
          const textarea = e.currentTarget;
          if ((textarea.value === "" || textarea.selectionStart === 0) && undo()) {
            e.preventDefault();
            return;
          }
        }
        onKeyDown(e);
      },
      [onKeyDown, undo],
    );

    return (
      <div className="ai-composer">
        <QueueIndicator count={queueCount} onClear={onClearQueue} />
        <div
          className={`ai-composer-surface${dragging ? " dragging" : ""}`}
          onDragOver={(e) => {
            if (!carriesFiles(e)) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          {(hasWorkspace || contexts.length > 0 || images.length > 0) && (
            <div className="ai-composer-top">
              {hasWorkspace && (
                <button
                  type="button"
                  className="ai-composer-at"
                  data-testid="composer-context"
                  title="添加上下文 (@)"
                  aria-label="添加上下文"
                  // 选择器靠“在它外面按下鼠标”来关闭；这里拦住，否则会先被关掉、再被这次点击重新打开
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenPicker();
                  }}
                >
                  <McIcons.At size={13} />
                </button>
              )}
              {contexts.map((ctx) => (
                <ContextChip key={ctx.id} item={ctx} onRemove={() => onRemoveContext(ctx.id)} />
              ))}
              {images.map((image) => (
                <div key={image.id} className="ai-composer-img">
                  <ImagePreview src={image.data} blobUrl={image.blobUrl} alt={image.name} />
                  <button
                    type="button"
                    className="ai-composer-img-rm"
                    title="移除图片"
                    aria-label={`移除图片 ${image.name ?? ""}`.trim()}
                    onClick={() => removeImage(image.id)}
                  >
                    <McIcons.Close size={10} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {isLoading && images.length > 0 && (
            <div className="ai-composer-notice" role="status">
              {IMAGES_WAIT}
            </div>
          )}

          <div className="ai-composer-input">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={onInputChange}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                isLoading
                  ? "继续输入，回复结束后发送"
                  : hasWorkspace
                    ? "问点什么，@ 引用文件"
                    : "问点什么…"
              }
              aria-label="给 AI 的消息"
              rows={1}
            />
          </div>

          {permissionControl}
          <div className="ai-composer-footer">
            <div className="ai-composer-tools">
              <ModeSelector mode={mode} onChange={onModeChange} />
              <ModelPicker
                model={model}
                onModelChange={onModelChange}
                whitelist={modelWhitelist}
                disabled={isLoading}
                compact
                isResizing={isResizing}
              />
            </div>
            <div className="ai-composer-actions">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  addFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="ai-composer-attach"
                data-testid="composer-attach"
                title={supportsVision ? "添加图片" : NO_VISION}
                aria-label={supportsVision ? "添加图片" : NO_VISION}
                disabled={!supportsVision}
                onClick={() => fileInputRef.current?.click()}
              >
                <McIcons.Image size={15} />
              </button>
              {isLoading ? (
                <button
                  type="button"
                  className="ai-composer-stop"
                  title={`停止（${formatShortcut("Escape")}）`}
                  aria-label="停止生成"
                  onClick={onStop}
                >
                  <McIcons.Stop size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  className="ai-composer-send"
                  title={`发送（${formatShortcut("Enter")}）`}
                  aria-label="发送"
                  disabled={!canSend}
                  onClick={onSend}
                >
                  <McIcons.ArrowUp size={15} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  },
);

ChatComposer.displayName = "ChatComposer";
