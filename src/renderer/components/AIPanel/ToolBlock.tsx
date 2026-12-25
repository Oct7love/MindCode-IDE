/**
 * ToolBlock - 一次工具调用。收起时是一行低干扰的追踪条（状态、图标、名称、路径），
 * 点击展开看参数、内容、结果或错误。写文件的调用交给 WriteFileToolBlock 显示差异；
 * 等待用户确认时，这一行换成确认卡片。
 */
import React, { useState, useCallback, memo, useMemo } from "react";
import { highlightCode, getLanguageFromPath } from "../MarkdownRenderer";
import { McIcons } from "../McIcons";
import { toolIcon, toolLabel } from "./aiIcons";
import { useFileStore } from "../../stores";
import { StatusMark } from "./StatusMark";
import { ToolConfirmCard, type ToolConfirm } from "./ToolConfirmCard";
import { CONFIRMED_TOOLS, declinedLabel } from "./toolSteps";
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
  /** 正在等用户决定要不要执行这一次 */
  confirm?: ToolConfirm;
}

/** 不可见的控制字符、零宽字符和改变显示方向的字符写成 \u{…}：确认时看到的必须就是会执行的 */
function revealHidden(text: string): string {
  return text.replace(
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g,
    (ch) => {
      const code = ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
      return `\\u{${code}}`;
    },
  );
}

/**
 * 命令在哪个目录里执行。和执行时一样按工作区根解析，再消掉 . 与 ..：
 * 在工作区里的写相对路径，不在的写出真正的绝对路径，不能让人误以为还在工作区里。
 */
function describeCwd(cwd: string, root: string | null): string {
  const slashed = cwd.replace(/\\/g, "/");
  if (!root) return slashed;
  const base = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const absolute = slashed.startsWith("/") || /^[a-zA-Z]:\//.test(slashed);
  const parts: string[] = [];
  for (const part of (absolute ? slashed : `${base}/${slashed}`).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  const resolved = `${/^[a-zA-Z]:/.test(parts[0] ?? "") ? "" : "/"}${parts.join("/")}`;
  if (resolved === base) return base.split("/").pop() || base;
  return resolved.startsWith(`${base}/`) ? resolved.slice(base.length + 1) : resolved;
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
  ({ id: _id, name, args, status, result, error, duration, onCopy, confirm }) => {
    const workspaceRoot = useFileStore((state) => state.workspaceRoot);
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

    // 写文件：显示差异。内容可以是空的（新建一个空文件）
    if (name === "workspace_writeFile" && pathStr && typeof args.content === "string") {
      return (
        <WriteFileToolBlock
          filePath={pathStr}
          newContent={args.content}
          status={status}
          error={error}
          confirm={confirm}
        />
      );
    }

    if (confirm) {
      const command = name === "terminal_execute" ? argStr(args.command) : "";
      if (command) {
        const cwd = describeCwd(argStr(args.cwd), workspaceRoot);
        return (
          <ToolConfirmCard confirm={confirm} title="请求运行命令" allowLabel="运行命令">
            {cwd && (
              <div className="tool-confirm-cwd" title={argStr(args.cwd) || workspaceRoot || cwd}>
                在 {cwd} 中运行
              </div>
            )}
            <pre className="tool-confirm-command">
              <span className="tool-confirm-prompt">$ </span>
              {revealHidden(command)}
            </pre>
          </ToolConfirmCard>
        );
      }
      // 模型给的参数不完整：照样要能决定，不能让整个任务卡在这里
      return (
        <ToolConfirmCard confirm={confirm} title={`请求执行：${toolLabel(name)}`} allowLabel="允许">
          <pre className="tool-confirm-command">{JSON.stringify(args, null, 2)}</pre>
        </ToolConfirmCard>
      );
    }

    const Icon = toolIcon(name);
    const label = toolLabel(name);
    const target = pathStr || argStr(args.cwd) || argStr(args.query) || argStr(args.command);
    const finished = status === "success" || status === "failed";
    const declined = declinedLabel({ status, error });
    const waiting = status === "pending" && CONFIRMED_TOOLS.includes(name);
    const detail = declined ?? (waiting ? "等待确认" : null);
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
          <StatusMark status={declined ? "declined" : status} />
          <Icon size={13} />
          <span className="tool-compact-label">{label}</span>
          {target && (
            <span className="tool-compact-path" title={target}>
              {target}
            </span>
          )}
          {detail && <span className="tool-block-detail">{detail}</span>}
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

            {status === "failed" && error && !declined && (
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
