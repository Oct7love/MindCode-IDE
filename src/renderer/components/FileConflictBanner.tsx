/**
 * 文件冲突提示条：磁盘上的文件被改了，而编辑器里这份还有没保存的改动。
 * 不自动覆盖任何一边，让用户选。
 */
import React from "react";
import { McIcons } from "./McIcons";
import "./FileConflictBanner.css";

interface FileConflictBannerProps {
  /** 放弃本地改动，载入磁盘上的内容 */
  onReload: () => void;
  /** 保留本地改动，不再提示 */
  onKeep: () => void;
  /** 打开对比视图 */
  onCompare: () => void;
}

export const FileConflictBanner: React.FC<FileConflictBannerProps> = ({
  onReload,
  onKeep,
  onCompare,
}) => (
  <div className="file-conflict-banner" data-testid="file-conflict-banner" role="alert">
    <McIcons.Warning size={14} />
    <span className="file-conflict-text">磁盘上的文件已被修改，而这里还有没保存的改动。</span>
    <button
      type="button"
      className="mc-button"
      data-testid="file-conflict-compare"
      onClick={onCompare}
    >
      对比
    </button>
    <button type="button" className="mc-button" data-testid="file-conflict-keep" onClick={onKeep}>
      保留我的改动
    </button>
    <button
      type="button"
      className="mc-button"
      data-testid="file-conflict-reload"
      title="放弃这里没保存的改动，载入磁盘上的内容"
      onClick={onReload}
    >
      改用磁盘版本
    </button>
  </div>
);
