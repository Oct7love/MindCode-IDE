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
import { pathSegments, resolveWorkspacePath } from "../../utils/paths";
import { revealHidden } from "../../utils/revealHidden";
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
  /** 写文件之前的备份 */
  checkpointId?: string;
  onCopy?: (content: string) => void;
  /** 正在等用户决定要不要执行这一次 */
  confirm?: ToolConfirm;
}

/**
 * 命令在哪个目录里执行，dir 是真正传给执行的那个路径。明显在工作区里的写成相对路径，其余写完整路径。
 * 就是工作区时不写文件夹的名字：它里面可能有个同名的子目录，看着就分不清了。
 * 带 .. 的不替用户换算：遇到符号链接，算出来的会和系统实际进入的目录不一样。
 */
function describeCwd(dir: string, root: string | null): string {
  if (!root) return ` ${dir} `;
  const segments = (path: string): string[] =>
    pathSegments(path).filter((part) => part && part !== ".");
  const base = segments(root);
  const parts = segments(dir);
  const inside = base.every((part, i) => parts[i] === part) && !parts.includes("..");
  if (!inside) return ` ${dir} `;
  const relative = parts.slice(base.length).join("/");
  return relative ? ` ${relative} ` : "项目根目录";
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
  ({ id: _id, name, args, status, result, error, duration, checkpointId, onCopy, confirm }) => {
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
          checkpointId={checkpointId}
          confirm={confirm}
        />
      );
    }

    if (confirm && name === "isolated_test")
      return (
        <ToolConfirmCard
          confirm={confirm}
          title="仅本次运行隔离测试"
          allowLabel="运行隔离测试"
          rejectLabel="取消"
        >
          <p className="tool-confirm-note">
            Linux ARM64 · 只读副本 · 禁止联网 · 不回写项目。仅向对话模型返回结果摘要。
          </p>
        </ToolConfirmCard>
      );
    if (confirm) {
      const command = name === "terminal_execute" ? argStr(args.command) : "";
      if (command) {
        const dir = resolveWorkspacePath(argStr(args.cwd), workspaceRoot);
        return (
          <ToolConfirmCard confirm={confirm} title="请求运行命令" allowLabel="运行命令">
            {dir && (
              <div className="tool-confirm-cwd" title={revealHidden(dir)}>
                在{revealHidden(describeCwd(dir, workspaceRoot))}中运行
              </div>
            )}
            <p className="tool-confirm-note">
              影响未知，可能改动项目或联网。无系统隔离，仅允许本次命令。也能访问项目外文件，独立后台进程可能继续运行。
            </p>
            <pre className="tool-confirm-command mc-scroll">
              <span className="tool-confirm-prompt">$ </span>
              {revealHidden(command)}
            </pre>
          </ToolConfirmCard>
        );
      }
      // 模型给的参数不完整：照样要能决定，不能让整个任务卡在这里
      return (
        <ToolConfirmCard confirm={confirm} title={`请求执行：${toolLabel(name)}`} allowLabel="允许">
          <pre className="tool-confirm-command mc-scroll">
            {revealHidden(JSON.stringify(args, null, 2))}
          </pre>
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
          aria-label={[target ? `${label} ${target}` : label, detail].filter(Boolean).join("，")}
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
