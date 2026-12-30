/**
 * DiffBlock - AI 写文件后的改动：文件名与增删行数、差异、一行状态。
 * 只负责显示：写盘之前的决定在确认卡片（ToolConfirmCard）里做，这里没有能写文件的按钮。
 */
import React, { memo, useCallback, useMemo, useState } from "react";
import { diffLines } from "../../utils/lineDiff";
import { splitPath } from "../../utils/paths";
import { revealHidden } from "../../utils/revealHidden";
import { DiffStat, DiffView } from "../diff/DiffView";
import { McIcons } from "../McIcons";
import "./DiffBlock.css";

interface DiffBlockProps {
  filePath: string;
  /** null：改之前的内容没有留下来，没法显示差异 */
  oldContent: string | null;
  newContent: string;
  status:
    | "正在写入…"
    | "已写入工作区（待审阅）"
    | "已写入工作区"
    | "已写入工作区 · 无可用快照"
    | "已保留修改"
    | "已还原修改";
  maxHeight?: number;
}

type ViewMode = "unified" | "split";

export const DiffBlock: React.FC<DiffBlockProps> = memo(
  ({ filePath, oldContent, newContent, status, maxHeight = 260 }) => {
    const [copied, setCopied] = useState(false);
    const [viewMode, setViewMode] = useState<ViewMode>("unified");
    const { name, dir } = splitPath(filePath);

    const stats = useMemo(() => {
      if (oldContent === null) return null;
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
      } catch (err) {
        console.error("Failed to copy:", err);
      }
    }, [newContent]);

    const viewButton = (
      mode: ViewMode,
      label: string,
      Icon: typeof McIcons.Rows,
    ): React.ReactElement => (
      <button
        type="button"
        className={`mc-icon-button${viewMode === mode ? " active" : ""}`}
        aria-pressed={viewMode === mode}
        aria-label={label}
        title={label}
        onClick={() => setViewMode(mode)}
      >
        <Icon size={14} />
      </button>
    );

    return (
      <div className="diff-block">
        <div className="diff-block-header">
          <McIcons.File size={13} />
          <span className="diff-block-filename" title={revealHidden(filePath)}>
            {revealHidden(name)}
          </span>
          <span className="diff-block-path">{revealHidden(dir)}</span>
          {stats && <DiffStat {...stats} />}
          <div className="diff-block-buttons">
            {viewButton("unified", "统一视图", McIcons.Rows)}
            {viewButton("split", "分栏视图", McIcons.Columns)}
            <button
              type="button"
              className={`mc-icon-button${copied ? " copied" : ""}`}
              onClick={handleCopyNew}
              aria-label="复制新内容"
              title={copied ? "已复制" : "复制新内容"}
            >
              {copied ? <McIcons.Check size={14} /> : <McIcons.Copy size={14} />}
            </button>
          </div>
        </div>

        {oldContent === null ? (
          <div className="diff-block-note">没有保存改之前的内容，没法显示差异</div>
        ) : (
          <DiffView before={oldContent} after={newContent} view={viewMode} maxHeight={maxHeight} />
        )}

        <div className="diff-block-status">
          {status === "已保留修改" && <McIcons.Check size={13} />}
          <span>{status}</span>
        </div>
      </div>
    );
  },
);

DiffBlock.displayName = "DiffBlock";
