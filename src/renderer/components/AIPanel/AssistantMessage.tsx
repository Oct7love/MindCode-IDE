/**
 * AssistantMessage - 一条 AI 回复：思考与工具记录（过程）在前，正文在后，没有气泡和角色标签。
 * 悬停时出现复制等操作，右键有多种复制格式；报错和中途停止各有自己的呈现方式。
 */
import React, { memo, useState, useCallback, useRef, useEffect } from "react";
import { MarkdownRenderer } from "../MarkdownRenderer";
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
    const [_isApplying, setIsApplying] = useState(false);

    const messageRef = useRef<HTMLDivElement>(null);

    // useFileStore 只调用一次，获取所有需要的方法
    const {
      workspaceRoot,
      openFile,
      updateFileContent,
      getActiveFile,
      openFiles,
      openPreviewFile,
    } = useFileStore();

    // 是不是报错由引擎标记（message.isError）。正常回复也可能以“Error:”开头，不能靠前缀猜；
    // 只有以前保存的、没有这个字段的消息才退回按前缀判断。
    const errorPrefix = /^(?:错误|Error)[:：]\s*/.exec(message.content);
    const hasError = message.isError ?? errorPrefix !== null;
    const wasInterrupted = INTERRUPTED_TAIL.test(message.content);
    /** 正文：去掉“错误:”前缀和末尾的“[已停止]”标记，它们各有自己的呈现方式 */
    const bodyText = (
      hasError && errorPrefix ? message.content.slice(errorPrefix[0].length) : message.content
    )
      .replace(INTERRUPTED_TAIL, "")
      .trimEnd();

    const failure = hasError ? parseProviderError(bodyText) : null;
    const toolCalls = (message.toolCalls ?? []) as ToolCallStatus[];
    // 停在某一步工具调用上时，那一步自己写着“已停止”
    const stoppedAtStep = !bodyText && toolCalls.at(-1)?.error === STOPPED;
    const thinkingNow = Boolean(thinkingText) || isThinking;

    // Apply 代码回调 - 流式输出中也可应用（超越 Cursor 的体验）
    const handleApplyCode = useCallback(
      async (code: string, language: string) => {
        console.log("[ApplyCode] Starting apply, language:", language);
        setIsApplying(true);

        try {
          // 1. 清理代码
          const cleanedCode = cleanCodeForApply(code);

          // 2. 检测文件路径
          let targetPath = detectFilePath(code, language, message.content);
          console.log("[ApplyCode] Detected path:", targetPath);

          // 3. 如果没有路径，尝试使用当前活动文件
          if (!targetPath) {
            const activeFile = getActiveFile();
            if (activeFile && !activeFile.path.includes("[Preview]")) {
              targetPath = activeFile.path;
              console.log("[ApplyCode] Using active file:", targetPath);
            }
          }

          // 4. 如果还是没有，生成新文件路径
          if (!targetPath) {
            const ext = getExtensionForLanguage(language);
            targetPath = `untitled-${Date.now()}.${ext}`;
            console.log("[ApplyCode] Generated new path:", targetPath);
          }

          const fileName = targetPath.split(/[/\\]/).pop() || "untitled";

          // 5. 如果有工作区，尝试写入文件
          if (workspaceRoot && window.mindcode?.fs?.writeFile) {
            // 构建完整路径
            const fullPath =
              targetPath.startsWith("/") || targetPath.match(/^[a-zA-Z]:/)
                ? targetPath
                : `${workspaceRoot}/${targetPath}`;

            console.log("[ApplyCode] Writing to:", fullPath);
            const result = await window.mindcode.fs.writeFile(fullPath, cleanedCode);

            if (result.success) {
              // 检查文件是否已打开
              const existingFile = openFiles.find((f) => f.path === fullPath);
              if (existingFile) {
                updateFileContent(existingFile.id, cleanedCode);
              }

              openFile({
                id: existingFile?.id || `file_${Date.now()}`,
                path: fullPath,
                name: fileName,
                content: cleanedCode,
                language: language,
                isDirty: false,
              });

              setFeedbackMessage(`已应用到 ${fileName}`);
              setShowFeedback(true);
              console.log("[ApplyCode] Applied to file:", fullPath);
              return;
            } else {
              console.warn("[ApplyCode] Write failed:", result.error);
            }
          }

          // 6. 没有工作区或写入失败，使用预览模式打开
          console.log("[ApplyCode] Using preview mode");
          openPreviewFile(targetPath, cleanedCode, "ai", language);

          setFeedbackMessage(`已在编辑器中打开`);
          setShowFeedback(true);
        } catch (err: unknown) {
          console.error("[ApplyCode] Error:", err);
          setFeedbackMessage("应用失败: " + (err instanceof Error ? err.message : "未知错误"));
          setShowFeedback(true);
        } finally {
          setIsApplying(false);
        }
      },
      [
        message.isStreaming,
        message.content,
        workspaceRoot,
        getActiveFile,
        openFile,
        openFiles,
        updateFileContent,
        openPreviewFile,
      ],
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
              {failure && (
                <div className="message-error" role="alert">
                  <McIcons.Warning size={14} />
                  <div className="message-error-body">
                    <p className="message-error-text">{failure.reason}</p>
                    {failure.source && <p className="message-error-source">{failure.source}</p>}
                  </div>
                </div>
              )}
              {!failure && bodyText && (
                <div className="message-card">
                  <div className="message-content">
                    <MarkdownRenderer
                      content={bodyText}
                      onOpenInEditor={handleOpenInEditor}
                      onApplyCode={handleApplyCode}
                      onPreviewCode={handlePreviewCode}
                    />
                    {message.isStreaming && <span className="streaming-cursor" />}
                  </div>
                </div>
              )}
              {wasInterrupted && !stoppedAtStep && (
                <div className="message-interrupted">已停止</div>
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
                onRetry && (hasError || wasInterrupted) ? () => onRetry(message.id) : undefined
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
