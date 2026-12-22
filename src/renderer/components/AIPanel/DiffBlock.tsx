import React, { useState, useCallback, memo, useMemo } from "react";
import { McIcons } from "../McIcons";
import "./DiffBlock.css";

export type DiffLineType = "unchanged" | "added" | "removed" | "context";

interface DiffLine {
  type: DiffLineType;
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

interface DiffBlockProps {
  filePath: string;
  oldContent?: string;
  newContent?: string;
  diffLines?: DiffLine[];
  language?: string;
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

// 简单的 diff 算法生成变更行
function computeDiffLines(oldContent: string, newContent: string): DiffLine[] {
  const oldLines = oldContent.split("\n");
  const newLines = newContent.split("\n");
  const result: DiffLine[] = [];

  // 简化版：使用 LCS 思路的基础比较
  let oldIdx = 0;
  let newIdx = 0;
  let oldLineNum = 1;
  let newLineNum = 1;

  while (oldIdx < oldLines.length || newIdx < newLines.length) {
    if (oldIdx >= oldLines.length) {
      // 剩余的都是新增
      result.push({
        type: "added",
        content: newLines[newIdx],
        newLineNumber: newLineNum++,
      });
      newIdx++;
    } else if (newIdx >= newLines.length) {
      // 剩余的都是删除
      result.push({
        type: "removed",
        content: oldLines[oldIdx],
        oldLineNumber: oldLineNum++,
      });
      oldIdx++;
    } else if (oldLines[oldIdx] === newLines[newIdx]) {
      // 相同行
      result.push({
        type: "unchanged",
        content: oldLines[oldIdx],
        oldLineNumber: oldLineNum++,
        newLineNumber: newLineNum++,
      });
      oldIdx++;
      newIdx++;
    } else {
      // 查找是否在后面能匹配到
      const oldInNew = newLines.indexOf(oldLines[oldIdx], newIdx);
      const newInOld = oldLines.indexOf(newLines[newIdx], oldIdx);

      if (oldInNew !== -1 && (newInOld === -1 || oldInNew - newIdx <= newInOld - oldIdx)) {
        // 新增行
        result.push({
          type: "added",
          content: newLines[newIdx],
          newLineNumber: newLineNum++,
        });
        newIdx++;
      } else if (newInOld !== -1) {
        // 删除行
        result.push({
          type: "removed",
          content: oldLines[oldIdx],
          oldLineNumber: oldLineNum++,
        });
        oldIdx++;
      } else {
        // 替换：先删除再新增
        result.push({
          type: "removed",
          content: oldLines[oldIdx],
          oldLineNumber: oldLineNum++,
        });
        result.push({
          type: "added",
          content: newLines[newIdx],
          newLineNumber: newLineNum++,
        });
        oldIdx++;
        newIdx++;
      }
    }
  }

  return result;
}

export const DiffBlock: React.FC<DiffBlockProps> = memo(
  ({
    filePath,
    oldContent = "",
    newContent = "",
    diffLines: providedDiffLines,
    language: _language = "plaintext",
    maxHeight = 400,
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

    // 计算或使用提供的 diff 行
    const diffLines = useMemo(() => {
      if (providedDiffLines) return providedDiffLines;
      return computeDiffLines(oldContent, newContent);
    }, [providedDiffLines, oldContent, newContent]);

    // 统计变更
    const stats = useMemo(() => {
      const added = diffLines.filter((l) => l.type === "added").length;
      const removed = diffLines.filter((l) => l.type === "removed").length;
      return { added, removed };
    }, [diffLines]);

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

    const getFileName = (path: string) => {
      const parts = path.split(/[/\\]/);
      return parts[parts.length - 1];
    };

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
            <span className="diff-block-filename">{getFileName(filePath)}</span>
            <span className="diff-block-path">{filePath}</span>
          </div>
          <div className="diff-block-header-right">
            {/* Stats */}
            <div className="diff-block-stats">
              {stats.added > 0 && (
                <span className="diff-block-stat diff-block-stat-added">+{stats.added}</span>
              )}
              {stats.removed > 0 && (
                <span className="diff-block-stat diff-block-stat-removed">-{stats.removed}</span>
              )}
            </div>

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

        {/* Diff Content */}
        <div className="diff-block-content" style={{ maxHeight }}>
          {viewMode === "unified" ? (
            <div className="diff-block-unified">
              {diffLines.map((line, idx) => (
                <div key={idx} className={`diff-line diff-line-${line.type}`}>
                  <span className="diff-line-gutter">
                    <span className="diff-line-number diff-line-number-old">
                      {line.oldLineNumber || ""}
                    </span>
                    <span className="diff-line-number diff-line-number-new">
                      {line.newLineNumber || ""}
                    </span>
                    <span className="diff-line-sign">
                      {line.type === "added" ? "+" : line.type === "removed" ? "-" : " "}
                    </span>
                  </span>
                  <span className="diff-line-content">
                    <code>{line.content}</code>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="diff-block-split">
              {/* Old Side */}
              <div className="diff-block-side diff-block-side-old">
                <div className="diff-block-side-header">原始</div>
                {diffLines
                  .filter((l) => l.type !== "added")
                  .map((line, idx) => (
                    <div key={idx} className={`diff-line diff-line-${line.type}`}>
                      <span className="diff-line-number">{line.oldLineNumber || ""}</span>
                      <span className="diff-line-content">
                        <code>{line.content}</code>
                      </span>
                    </div>
                  ))}
              </div>
              {/* New Side */}
              <div className="diff-block-side diff-block-side-new">
                <div className="diff-block-side-header">修改后</div>
                {diffLines
                  .filter((l) => l.type !== "removed")
                  .map((line, idx) => (
                    <div key={idx} className={`diff-line diff-line-${line.type}`}>
                      <span className="diff-line-number">{line.newLineNumber || ""}</span>
                      <span className="diff-line-content">
                        <code>{line.content}</code>
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>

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
