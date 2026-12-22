/**
 * ToolBlock - 一次工具调用。收起时是一行低干扰的追踪条（状态、图标、名称、路径），
 * 点击展开看参数、内容、结果或错误。写文件的调用交给 WriteFileToolBlock 显示差异。
 */
import React, { useState, useCallback, memo, useMemo } from "react";
import { highlightCode, getLanguageFromPath } from "../MarkdownRenderer";
import { McIcons } from "../McIcons";
import { toolIcon, toolLabel } from "./aiIcons";
import { StatusMark } from "./StatusMark";
import { WriteFileToolBlock } from "./WriteFileToolBlock";
import "./ToolBlock.css";

export type ToolStatus = "pending" | "running" | "success" | "failed";

/** 工具实参/结果来自模型与工具的 JSON，读取字符串字段时统一收窄 */
const argStr = (value: unknown): string => (typeof value === "string" ? value : "");
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface ToolBlockProps {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: ToolStatus;
  result?: unknown;
  error?: string;
  duration?: number;
  onCopy?: (content: string) => void;
}

/** 展开后显示的参数：写文件的正文另起一节显示，这里只留占位 */
function formatArgs(args: Record<string, unknown>): string {
  if (typeof args.content === "string") {
    const { content: _content, ...rest } = args;
    return JSON.stringify({ ...rest, content: "（见下方“内容”）" }, null, 2);
  }
  return JSON.stringify(args, null, 2);
}

export const ToolBlock: React.FC<ToolBlockProps> = memo(
  ({ id, name, args, status, result, error, duration, onCopy }) => {
    const [expanded, setExpanded] = useState(false);
    const [copied, setCopied] = useState(false);

    const handleCopy = useCallback(async () => {
      const text = result ? JSON.stringify(result, null, 2) : JSON.stringify(args, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
        onCopy?.(text);
      } catch (err) {
        console.error("Failed to copy:", err);
      }
    }, [result, args, onCopy]);

    const pathStr = argStr(args.path);
    const contentStr = argStr(args.content);
    const language = pathStr ? getLanguageFromPath(pathStr) : "text";
    const highlightedContent = useMemo(
      () => (contentStr ? highlightCode(contentStr, language) : null),
      [contentStr, language],
    );

    // 写文件：显示差异和接受 / 拒绝
    if (name === "workspace_writeFile" && pathStr && contentStr) {
      return (
        <WriteFileToolBlock
          id={id}
          filePath={pathStr}
          newContent={contentStr}
          status={status}
          error={error}
          duration={duration}
        />
      );
    }

    const Icon = toolIcon(name);
    const label = toolLabel(name);
    const target = pathStr || argStr(args.cwd) || argStr(args.query) || argStr(args.command);
    const finished = status === "success" || status === "failed";
    const readFileContent =
      name === "workspace_readFile" && isRecord(result) ? argStr(result.content) : "";

    return (
      <div className={`tool-block${expanded ? " expanded" : ""}`}>
        <button
          type="button"
          className="tool-block-compact"
          aria-expanded={expanded}
          aria-label={target ? `${label} ${target}` : label}
          onClick={() => setExpanded(!expanded)}
        >
          <StatusMark status={status} />
          <Icon size={13} />
          <span className="tool-compact-label">{label}</span>
          {target && (
            <span className="tool-compact-path" title={target}>
              {target}
            </span>
          )}
          {duration !== undefined && duration > 0 && finished && (
            <span className="tool-block-duration">{duration}ms</span>
          )}
          <McIcons.ChevronRight size={11} className="tool-compact-chevron" />
        </button>

        {expanded && (
          <div className="tool-block-content">
            <button
              type="button"
              className={`tool-block-copy mc-icon-button${copied ? " copied" : ""}`}
              title={copied ? "已复制" : "复制"}
              aria-label="复制"
              onClick={handleCopy}
            >
              {copied ? <McIcons.Check size={12} /> : <McIcons.Copy size={12} />}
            </button>

            <div className="tool-block-section">
              <div className="tool-block-section-title">参数</div>
              <pre className="tool-block-json">{formatArgs(args)}</pre>
            </div>

            {highlightedContent && (
              <div className="tool-block-section">
                <div className="tool-block-section-title">
                  内容
                  {pathStr && <span className="tool-block-lang-badge">{language}</span>}
                </div>
                <div className="tool-block-code-preview">
                  <code>{highlightedContent}</code>
                </div>
              </div>
            )}

            {status === "success" && Boolean(result) && (
              <div className="tool-block-section">
                <div className="tool-block-section-title">结果</div>
                {readFileContent ? (
                  <div className="tool-block-code-preview">
                    <code>{highlightCode(readFileContent, language)}</code>
                  </div>
                ) : (
                  <pre className="tool-block-json">
                    {typeof result === "string" ? result : JSON.stringify(result, null, 2)}
                  </pre>
                )}
              </div>
            )}

            {status === "failed" && error && (
              <div className="tool-block-section">
                <div className="tool-block-section-title tool-block-section-error">错误</div>
                <pre className="tool-block-error">{error}</pre>
              </div>
            )}
          </div>
        )}
      </div>
    );
  },
);

ToolBlock.displayName = "ToolBlock";
