/**
 * DiffBlock - AI 写文件后的改动：文件名与增删行数、差异、状态。
 */
import React, { useState, useCallback, memo, useMemo } from "react";
import { diffLines } from "../../utils/lineDiff";
import { splitPath } from "../../utils/paths";
import { DiffStat, DiffView } from "../diff/DiffView";
import { McIcons } from "../McIcons";
import "./DiffBlock.css";

interface DiffBlockProps {
  filePath: string;
  oldContent?: string;
  newContent?: string;
  maxHeight?: number;
  onCopy?: (content: string) => void;
  // Phase 1 新增
  onApply?: () => void | Promise<void>;
  onReject?: () => void;
  onOpenInEditor?: () => void;
  showActions?: boolean;
  isApplied?: boolean;
  isApplying?: boolean;
  isRejected?: boolean;
}

export const DiffBlock: React.FC<DiffBlockProps> = memo(
  ({
    filePath,
    oldContent = "",
    newContent = "",
    maxHeight = 260,
    onCopy,
    onApply,
    onReject,
    onOpenInEditor,
    showActions = true,
    isApplied = false,
    isApplying = false,
    isRejected = false,
  }) => {
    const [copied, setCopied] = useState(false);
    const [viewMode, setViewMode] = useState<"unified" | "split">("unified");

    const stats = useMemo(() => {
      const lines = diffLines(oldContent, newContent);
      return {
        added: lines.filter((l) => l.type === "added").length,
        removed: lines.filter((l) => l.type === "removed").length,
      };
    }, [oldContent, newContent]);

    const handleCopyNew = useCallback(async () => {
      try {
        await navigator.clipboard.writeText(newContent);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
        onCopy?.(newContent);
      } catch (err) {
        console.error("Failed to copy:", err);
      }
    }, [newContent, onCopy]);

    const { name, dir } = splitPath(filePath, null);

    // 状态类名
    const statusClass = isApplied ? "diff-block-applied" : isRejected ? "diff-block-rejected" : "";

    return (
      <div className={`diff-block ${statusClass}`}>
        {/* Header */}
        <div className="diff-block-header">
          <div className="diff-block-header-left">
            <span className="diff-block-file-icon">
              <McIcons.File size={14} />
            </span>
            <span className="diff-block-filename" title={filePath}>
              {name}
            </span>
            <span className="diff-block-path">{dir}</span>
          </div>
          <div className="diff-block-header-right">
            <DiffStat {...stats} />

            {/* View Mode Toggle */}
            <div className="diff-block-view-toggle">
              <button
                type="button"
                className={`mc-icon-button diff-block-view-btn ${viewMode === "unified" ? "active" : ""}`}
                aria-pressed={viewMode === "unified"}
                aria-label="统一视图"
                title="统一视图"
                onClick={() => setViewMode("unified")}
              >
                <McIcons.Rows size={14} />
              </button>
              <button
                type="button"
                className={`mc-icon-button diff-block-view-btn ${viewMode === "split" ? "active" : ""}`}
                aria-pressed={viewMode === "split"}
                aria-label="分栏视图"
                title="分栏视图"
                onClick={() => setViewMode("split")}
              >
                <McIcons.Columns size={14} />
              </button>
            </div>

            {/* Copy Button */}
            <button
              type="button"
              className={`mc-icon-button diff-block-btn ${copied ? "copied" : ""}`}
              onClick={handleCopyNew}
              aria-label="复制新内容"
              title={copied ? "已复制" : "复制新内容"}
            >
              {copied ? <McIcons.Check size={14} /> : <McIcons.Copy size={14} />}
            </button>
          </div>
        </div>

        <DiffView before={oldContent} after={newContent} view={viewMode} maxHeight={maxHeight} />

        {/* Actions Bar */}
        {showActions && (onApply || onReject || onOpenInEditor) && (
          <div className="diff-block-actions">
            {isApplied ? (
              <span className="diff-block-status diff-block-status-applied">
                <McIcons.Check size={14} />
                已应用
              </span>
            ) : isRejected ? (
              <span className="diff-block-status diff-block-status-rejected">
                <McIcons.Close size={14} />
                已拒绝
              </span>
            ) : (
              <>
                {onApply && (
                  <button
                    type="button"
                    className="mc-button mc-button--primary diff-block-action-btn diff-block-action-apply"
                    onClick={onApply}
                    disabled={isApplying}
                    title="把这次修改写入文件"
                  >
                    {isApplying ? "应用中…" : "应用"}
                  </button>
                )}
                {onReject && (
                  <button
                    type="button"
                    className="mc-button diff-block-action-btn diff-block-action-reject"
                    onClick={onReject}
                    disabled={isApplying}
                    title="不采用这次修改"
                  >
                    拒绝
                  </button>
                )}
                {onOpenInEditor && (
                  <button
                    type="button"
                    className="mc-button diff-block-action-btn diff-block-action-editor"
                    onClick={onOpenInEditor}
                    disabled={isApplying}
                    title="在编辑器里打开修改后的内容"
                  >
                    在编辑器中打开
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  },
);

DiffBlock.displayName = "DiffBlock";
