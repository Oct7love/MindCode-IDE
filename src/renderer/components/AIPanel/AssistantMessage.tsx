/**
 * AssistantMessage - 一条 AI 回复：思考与工具记录（过程）在前，正文在后，没有气泡和角色标签。
 * 悬停时出现复制等操作，右键有多种复制格式；报错和中途停止各有自己的呈现方式。
 */
import React, { memo, useState, useCallback, useRef, useEffect } from "react";
import { MarkdownRenderer } from "../MarkdownRenderer";
import { ApplyCode, type ApplyRequest } from "./ApplyCode";
import type { ToolConfirm } from "./ToolConfirmCard";
import { ToolTrail } from "./ToolTrail";
import { STOPPED } from "./toolSteps";
import { parseProviderError } from "./replyText";
import { ThinkingBlock } from "./ThinkingBlock";
import { ThinkingUI } from "./ThinkingUI";
import { MessageActions } from "./MessageActions";
import type { ContextMenuPosition } from "./MessageContextMenu";
import { MessageContextMenu } from "./MessageContextMenu";
import { CopyFeedback } from "./CopyFeedback";
import type { ThinkingUIData, AIMode, ToolCallStatus } from "../../stores";
import { useFileStore } from "../../stores";
import { cleanCodeForApply, detectFilePath, getExtensionForLanguage } from "./utils/applyService";
import { McIcons } from "../McIcons";
import { getPlatform } from "../../utils/platform";
import "./AssistantMessage.css";
import "./MessageContextMenu.css";

/** 用户按下停止时，引擎在回复末尾写入的标记；只认结尾处的，正文里提到这几个字不算 */
const INTERRUPTED_TAIL = /\n*\[已停止\]\s*$/;

interface Message {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  mode?: AIMode;
  toolCalls?: {
    id: string;
    name: string;
    args: Record<string, unknown>;
    status: string;
    result?: unknown;
    error?: string;
  }[];
  plan?: { title: string; tasks: { id: string; label: string; status?: string }[] };
  /** 已经存下的思考过程；正在进行的那一段由 thinkingText 传入 */
  thinkingContent?: string;
  isStreaming?: boolean;
  /** 引擎标记的报错；旧消息没有这个字段 */
  isError?: boolean;
  streamError?: string;
  thinkingUI?: ThinkingUIData; // Thinking UI 结构化数据
}

interface AssistantMessageProps {
  message: Message;
  isLast: boolean;
  /** 这条回复还没结束（包括正在执行工具、还没有文字的时候） */
  isGenerating?: boolean;
  /** 正在等用户决定的工具调用 */
  confirm?: ToolConfirm;
  /** 思考过程文本（仅流式时传入） */
  thinkingText?: string;
  /** 是否正在思考 */
  isThinking?: boolean;
  /** 流式 Thinking UI 数据（仅流式时传入） */
  streamingThinkingUI?: Partial<ThinkingUIData>;
  /** Thinking UI 开始时间 */
  thinkingUIStartTime?: number | null;
  onCopy?: (content: string) => void;
  onCopyTool?: (content: string) => void;
  onRetry?: (messageId: string) => void;
  onConfigure?: () => void;
  /** 全局复制成功回调 (用于显示 Toast) */
  onCopySuccess?: (format: string) => void;
  /** 全局复制失败回调 */
  onCopyError?: (error: string) => void;
}

export const AssistantMessage: React.FC<AssistantMessageProps> = memo(
  ({
    message,
    isLast: _isLast,
    isGenerating = false,
    confirm,
    thinkingText,
    isThinking = false,
    streamingThinkingUI,
    thinkingUIStartTime,
    onCopy,
    onCopyTool,
    onRetry,
    onConfigure,
    onCopySuccess,
    onCopyError,
  }) => {
    // 所有 useState 放在最前面，顺序固定
    const [isHovered, setIsHovered] = useState(false);
    const [isFocused, setIsFocused] = useState(false);
    const [contextMenu, setContextMenu] = useState<{
      isOpen: boolean;
      position: ContextMenuPosition;
    }>({ isOpen: false, position: { x: 0, y: 0 } });
    const [showFeedback, setShowFeedback] = useState(false);
    const [feedbackMessage, setFeedbackMessage] = useState("");

    const messageRef = useRef<HTMLDivElement>(null);

    // useFileStore 只调用一次，获取所有需要的方法
    const { workspaceRoot, getActiveFile, openPreviewFile } = useFileStore();

    // 是不是报错由引擎标记（message.isError）。正常回复也可能以“Error:”开头，不能靠前缀猜；
    // 只有以前保存的、没有这个字段的消息才退回按前缀判断。
    const errorPrefix = /^(?:错误|Error)[:：]\s*/.exec(message.content);
    const hasError = message.isError ?? errorPrefix !== null;
    const wasInterrupted = INTERRUPTED_TAIL.test(message.content);
    /** 正文：去掉“错误:”前缀和末尾的“[已停止]”标记，它们各有自己的呈现方式 */
    const bodyText = (
      hasError && !message.streamError && errorPrefix
        ? message.content.slice(errorPrefix[0].length)
        : message.content
    )
      .replace(INTERRUPTED_TAIL, "")
      .trimEnd();

    const failure = hasError
      ? parseProviderError(message.streamError?.replace(/^(?:错误|Error)[:：]\s*/, "") ?? bodyText)
      : null;
    const toolCalls = (message.toolCalls ?? []) as ToolCallStatus[];
    // 停在某一步工具调用上时，那一步自己写着“已停止”
    const stoppedAtStep = !bodyText && toolCalls.at(-1)?.error === STOPPED;
    const thinkingNow = Boolean(thinkingText) || isThinking;

    /** 点了代码块的“应用”：先看差异再决定写不写（见 ApplyCode） */
    const [applyRequest, setApplyRequest] = useState<ApplyRequest | null>(null);
    const applyRef = useRef<ApplyRequest | null>(null);
    // 换了项目就收走：路径是相对原来那个项目的，留着会写进新项目里同名的文件
    useEffect(() => {
      applyRef.current?.settle(false);
      setApplyRequest(null);
    }, [workspaceRoot]);

    // 返回有没有写进去；同一条回复里再点另一段时，上一段就不写了
    const handleApplyCode = useCallback(
      (code: string, language: string): Promise<boolean> => {
        const content = cleanCodeForApply(code);
        // 没写明是哪个文件时用当前打开的文件，再没有就新建一个
        const active = getActiveFile();
        const path =
          detectFilePath(code, language, message.content) ??
          (active && !active.isPreview ? active.path : null) ??
          `untitled-${Date.now()}.${getExtensionForLanguage(language)}`;

        applyRef.current?.settle(false);
        if (!workspaceRoot) {
          openPreviewFile(path, content, "ai", language);
          setFeedbackMessage("已在编辑器中打开");
          setShowFeedback(true);
          return Promise.resolve(false);
        }
        return new Promise((settle) => {
          const request = { id: (applyRef.current?.id ?? 0) + 1, path, content, settle };
          applyRef.current = request;
          setApplyRequest(request);
        });
      },
      [message.content, workspaceRoot, getActiveFile, openPreviewFile],
    );

    // 点击代码预览 - 在编辑器中显示代码（不写入文件）
    const handlePreviewCode = useCallback(
      (code: string, language: string) => {
        // 流式输出时不允许预览
        if (message.isStreaming) {
          console.log("[PreviewCode] Blocked during streaming");
          return;
        }

        console.log("[PreviewCode] Opening preview, language:", language);

        // 清理代码
        const cleanedCode = cleanCodeForApply(code);

        // 生成预览文件名
        const ext = getExtensionForLanguage(language);
        const previewPath = `preview-${Date.now()}.${ext}`;

        // 使用预览模式打开
        openPreviewFile(previewPath, cleanedCode, "ai", language);

        setFeedbackMessage("已在编辑器中预览");
        setShowFeedback(true);
      },
      [message.isStreaming, openPreviewFile],
    );

    // 右键菜单处理
    const handleContextMenu = useCallback((e: React.MouseEvent) => {
      // 如果用户选中了文本，不劫持默认行为
      const selection = window.getSelection();
      if (selection && selection.toString().trim().length > 0) {
        return;
      }

      e.preventDefault();
      setContextMenu({
        isOpen: true,
        position: { x: e.clientX, y: e.clientY },
      });
    }, []);

    // 关闭右键菜单
    const handleCloseContextMenu = useCallback(() => {
      setContextMenu((prev) => ({ ...prev, isOpen: false }));
    }, []);

    // 复制成功处理
    const handleCopySuccess = useCallback(
      (format: string) => {
        setFeedbackMessage(`已复制 ${format} 到剪贴板`);
        setShowFeedback(true);
        onCopySuccess?.(format);
        onCopy?.(message.content);
      },
      [message.content, onCopy, onCopySuccess],
    );

    // 复制失败处理
    const handleCopyError = useCallback(
      (error: string) => {
        setFeedbackMessage("复制失败");
        setShowFeedback(true);
        onCopyError?.(error);
      },
      [onCopyError],
    );

    // 隐藏反馈
    const handleHideFeedback = useCallback(() => {
      setShowFeedback(false);
    }, []);

    // Phase 2: 在编辑器中打开代码预览
    const handleOpenInEditor = useCallback(
      (code: string, language: string, filename?: string) => {
        // 根据语言推断文件扩展名
        const extMap: Record<string, string> = {
          typescript: "ts",
          javascript: "js",
          python: "py",
          java: "java",
          go: "go",
          rust: "rs",
          c: "c",
          cpp: "cpp",
          css: "css",
          html: "html",
          json: "json",
          yaml: "yml",
          bash: "sh",
          sql: "sql",
          text: "txt",
        };
        const ext = extMap[language.toLowerCase()] || "txt";
        const path = filename || `untitled-${Date.now()}.${ext}`;
        openPreviewFile(path, code, "ai", language);
      },
      [openPreviewFile],
    );

    // 快捷键处理
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        // 只在当前消息被 hover 或 focus 时响应
        if (!isHovered && !isFocused) return;

        // 如果用户选中了文本，不劫持
        const selection = window.getSelection();
        if (selection && selection.toString().trim().length > 0) {
          return;
        }

        // 如果是流式输出中，不响应
        if (message.isStreaming) return;

        // 按键发生在代码编辑器里：要复制的是代码。编辑器自己管理选区，上面那个判断看不到
        if (e.target instanceof Element && e.target.closest(".monaco-editor")) return;

        const modKey = getPlatform() === "mac" ? e.metaKey : e.ctrlKey;

        // Ctrl/Cmd + C；按住 Shift 时键值是大写的 C
        if (modKey && e.key.toLowerCase() === "c") {
          e.preventDefault();
          // 导入并使用 copyService
          import("./utils/copyService").then(({ copyMessage }) => {
            const format = e.shiftKey ? "plaintext" : "markdown";
            copyMessage(message.content, format).then((result) => {
              if (result.success) {
                handleCopySuccess(e.shiftKey ? "纯文本" : "Markdown");
              } else {
                handleCopyError(result.error || "Copy failed");
              }
            });
          });
        }
      };

      if (isHovered || isFocused) {
        document.addEventListener("keydown", handleKeyDown);
      }

      return () => {
        document.removeEventListener("keydown", handleKeyDown);
      };
    }, [
      isHovered,
      isFocused,
      message.content,
      message.isStreaming,
      handleCopySuccess,
      handleCopyError,
    ]);

    return (
      <div
        ref={messageRef}
        className={`assistant-message group ${message.isStreaming ? "streaming" : ""} ${hasError ? "error" : ""} ${wasInterrupted ? "interrupted" : ""}`}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        onContextMenu={handleContextMenu}
        tabIndex={0}
        role="article"
        aria-label="AI 消息"
      >
        {/* 消息体 */}
        <div className="message-body">
          {/* 过程：之前各轮的思考、工具记录、正在进行的思考，都排在回答正文之前 */}
          {(toolCalls.length > 0 || message.thinkingContent || thinkingNow) && (
            <div className="message-process">
              {message.thinkingContent && (
                <ThinkingBlock content={message.thinkingContent} isThinking={false} />
              )}
              <ToolTrail
                calls={toolCalls}
                active={isGenerating && !bodyText}
                confirm={confirm}
                onCopy={onCopyTool}
              />
              {thinkingNow && (
                <ThinkingBlock content={thinkingText ?? ""} isThinking={isThinking} />
              )}
            </div>
          )}

          {/* Thinking UI 模式：使用结构化 UI */}
          {message.thinkingUI || streamingThinkingUI ? (
            <ThinkingUI
              data={message.thinkingUI || streamingThinkingUI || {}}
              isStreaming={message.isStreaming}
              startTime={thinkingUIStartTime || undefined}
              renderMarkdown={(content) => (
                <MarkdownRenderer content={content} onOpenInEditor={handleOpenInEditor} />
              )}
            />
          ) : (
            <>
              {(!failure || message.streamError) && bodyText && (
                <div className="message-card">
                  <div className="message-content">
                    <MarkdownRenderer
                      content={bodyText}
                      onOpenInEditor={handleOpenInEditor}
                      // 还没写完时不给：代码块可能只收到一半，应用的会是半截
                      onApplyCode={
                        isGenerating || hasError || wasInterrupted ? undefined : handleApplyCode
                      }
                      onPreviewCode={handlePreviewCode}
                    />
                    {message.isStreaming && <span className="streaming-cursor" />}
                  </div>
                </div>
              )}
              {failure && (
                <div className="message-error" role="alert">
                  <McIcons.Warning size={14} />
                  <div className="message-error-body">
                    <p className="message-error-text">
                      {message.streamError && "回复中断，已保留收到的内容。"}
                      {failure.reason}
                    </p>
                    {failure.source && <p className="message-error-source">{failure.source}</p>}
                    {onConfigure &&
                      /供应商|API Key|密钥|接口地址|模型配置/.test(failure.reason) && (
                        <button className="mc-button message-retry" onClick={onConfigure}>
                          编辑供应商
                        </button>
                      )}
                    {onRetry && !isGenerating && (
                      <button
                        type="button"
                        className="mc-button message-retry"
                        onClick={() => onRetry(message.id)}
                      >
                        <McIcons.Refresh size={12} />
                        重试
                      </button>
                    )}
                  </div>
                </div>
              )}
              {applyRequest && (
                <div className="message-process message-apply">
                  <ApplyCode
                    key={applyRequest.id}
                    request={applyRequest}
                    onCancel={() => setApplyRequest(null)}
                  />
                </div>
              )}
              {wasInterrupted && !stoppedAtStep && (
                <div className="message-interrupted">
                  <McIcons.Stop size={14} />
                  已手动停止生成
                </div>
              )}
            </>
          )}

          {/* 操作栏 - 文本下方，hover 显示 */}
          {(isHovered || isFocused) && !message.isStreaming && (
            <MessageActions
              content={message.content}
              onCopySuccess={handleCopySuccess}
              onCopyError={handleCopyError}
              onRetry={
                // 没有接重试处理时不显示这个按钮：点了没有反应的入口不该出现
                onRetry && !hasError && wasInterrupted ? () => onRetry(message.id) : undefined
              }
              position="inline"
              showCopyMenu={true}
              compact={true}
            />
          )}

          {/* Plan 卡片 */}
          {message.plan && (
            <div className="message-plan">
              <div className="plan-header">
                <McIcons.ListChecks size={14} />
                <span className="plan-title">{message.plan.title}</span>
              </div>
              <div className="plan-tasks">
                {message.plan.tasks.slice(0, 4).map((t: { id: string; label: string }) => (
                  <div key={t.id} className="plan-task">
                    <McIcons.Dot size={10} className="task-bullet" />
                    <span className="task-label">{t.label}</span>
                  </div>
                ))}
                {message.plan.tasks.length > 4 && (
                  <div className="plan-more">还有 {message.plan.tasks.length - 4} 项</div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 右键菜单 */}
        <MessageContextMenu
          isOpen={contextMenu.isOpen}
          position={contextMenu.position}
          content={message.content}
          onClose={handleCloseContextMenu}
          onCopySuccess={handleCopySuccess}
          onCopyError={handleCopyError}
        />

        {/* 本地反馈 (复制/应用成功) */}
        <CopyFeedback
          show={showFeedback}
          message={feedbackMessage}
          position="top"
          duration={1500}
          onHide={handleHideFeedback}
        />
      </div>
    );
  },
);

AssistantMessage.displayName = "AssistantMessage";
