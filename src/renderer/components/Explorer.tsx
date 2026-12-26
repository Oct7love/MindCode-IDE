/**
 * Explorer - 资源管理器：工作区名一行（悬停时出现操作按钮）加文件树；
 * 没有打开文件夹时给出引导。
 */
import React, { useMemo, useState } from "react";
import type { GitFileStatus } from "@shared/types/ipc";
import type { TreeNode } from "../stores";
import { McIcons } from "./McIcons";
import { VirtualFileTree } from "./VirtualFileTree";
import { NO_DECORATIONS, buildGitDecorations } from "./fileTree/gitDecorations";
import "./Sidebar.css";

interface ExplorerProps {
  workspaceRoot: string | null;
  workspaceName: string;
  tree: TreeNode[];
  selectedPath: string;
  contextMenuPath: string | null;
  gitFiles: GitFileStatus[];
  onOpenFolder: () => void;
  onSelect: (path: string, name: string) => void;
  onContextMenu: (e: React.MouseEvent, path: string, name: string, isFolder: boolean) => void;
  onLoadChildren: (path: string) => Promise<TreeNode[]>;
  onNewFile: (parentPath: string) => void;
  onNewFolder: (parentPath: string) => void;
  onRefresh: () => void;
}

export const Explorer: React.FC<ExplorerProps> = ({
  workspaceRoot,
  workspaceName,
  tree,
  selectedPath,
  contextMenuPath,
  gitFiles,
  onOpenFolder,
  onSelect,
  onContextMenu,
  onLoadChildren,
  onNewFile,
  onNewFolder,
  onRefresh,
}) => {
  const [collapseSignal, setCollapseSignal] = useState(0);
  const gitDecorations = useMemo(
    () => (workspaceRoot ? buildGitDecorations(gitFiles, workspaceRoot) : NO_DECORATIONS),
    [gitFiles, workspaceRoot],
  );

  if (!workspaceRoot) {
    return (
      <div className="explorer-empty" data-testid="explorer-empty">
        <p className="explorer-empty-title">还没有打开文件夹</p>
        <p className="explorer-empty-text">
          打开一个项目文件夹，在这里浏览文件，并让 AI 读写其中的代码。
        </p>
        <button type="button" className="mc-button" onClick={onOpenFolder}>
          打开文件夹
        </button>
      </div>
    );
  }

  const stop = (handler: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    handler();
  };

  return (
    <>
      <div
        className="tree-header"
        onContextMenu={(e) => {
          e.preventDefault();
          onContextMenu(e, workspaceRoot, workspaceName, true);
        }}
      >
        <button
          type="button"
          className="tree-header-label"
          onClick={onOpenFolder}
          title="打开其他文件夹"
        >
          {workspaceName}
        </button>
        <div className="tree-header-actions">
          <button
            type="button"
            className="mc-icon-button"
            data-testid="explorer-new-file"
            title="新建文件"
            aria-label="新建文件"
            onClick={stop(() => onNewFile(workspaceRoot))}
          >
            <McIcons.FilePlus size={14} />
          </button>
          <button
            type="button"
            className="mc-icon-button"
            data-testid="explorer-new-folder"
            title="新建文件夹"
            aria-label="新建文件夹"
            onClick={stop(() => onNewFolder(workspaceRoot))}
          >
            <McIcons.FolderPlus size={14} />
          </button>
          <button
            type="button"
            className="mc-icon-button"
            data-testid="explorer-refresh"
            title="刷新"
            aria-label="刷新"
            onClick={stop(onRefresh)}
          >
            <McIcons.Refresh size={14} />
          </button>
          <button
            type="button"
            className="mc-icon-button"
            data-testid="explorer-collapse"
            title="全部折叠"
            aria-label="全部折叠"
            onClick={stop(() => setCollapseSignal((n) => n + 1))}
          >
            <McIcons.CollapseAll size={14} />
          </button>
        </div>
      </div>
      <VirtualFileTree
        tree={tree}
        selected={selectedPath}
        contextMenuPath={contextMenuPath}
        gitDecorations={gitDecorations}
        collapseSignal={collapseSignal}
        resetKey={workspaceRoot}
        onSelect={onSelect}
        onContextMenu={onContextMenu}
        onLoadChildren={onLoadChildren}
      />
    </>
  );
};
