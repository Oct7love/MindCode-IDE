/**
 * WelcomePage - 没有打开文件时显示在编辑区的欢迎页。
 *
 * 左对齐的效率面板：品牌、开始操作、最近打开、一行快捷键提示。
 * 开始操作随“是否已打开文件夹”变化：已打开时不再提示打开文件夹，而是引导去找文件。
 */
import React, { useState } from "react";
import { MindCodeLogo } from "./MindCodeLogo";
import { McIcons, type McIconProps } from "./McIcons";
import {
  getRecentWorkspaces,
  formatTimeAgo,
  type RecentWorkspace,
} from "../services/recentWorkspaces";
import { formatShortcut, getPlatform, type Platform } from "../utils/platform";
import "./WelcomePage.css";

/** 欢迎页最多显示的最近项目数 */
const MAX_RECENT_PROJECTS = 5;
/** 路径超过这个长度时从开头截断，保留最有辨识度的末尾几段 */
const MAX_PATH_LENGTH = 46;

export interface WelcomePageProps {
  hasWorkspace: boolean;
  workspaceName?: string;
  /** 默认取当前平台；测试里显式传入 */
  platform?: Platform;
  /** 应用版本号（来自主进程）；还没取到时不显示 */
  version?: string;
  onNewChat: () => void;
  onQuickOpen: () => void;
  onOpenTerminal: () => void;
  onOpenFolder: () => void;
  onOpenRecentFolder: (path: string) => void;
}

interface StartAction {
  label: string;
  Icon: React.FC<McIconProps>;
  /** formatShortcut 的写法；没有可用快捷键的操作不显示键帽 */
  shortcut?: string;
  run: () => void;
}

function shortenPath(path: string): string {
  if (path.length <= MAX_PATH_LENGTH) return path;
  const tail = path.slice(path.length - MAX_PATH_LENGTH + 1);
  const separator = tail.search(/[/\\]/);
  return `…${separator > 0 ? tail.slice(separator) : tail}`;
}

function loadRecentWorkspaces(): RecentWorkspace[] {
  try {
    return getRecentWorkspaces().slice(0, MAX_RECENT_PROJECTS);
  } catch (err) {
    console.warn(
      "[WelcomePage] Failed to load recent workspaces:",
      err instanceof Error ? err.message : err,
    );
    return [];
  }
}

export const WelcomePage: React.FC<WelcomePageProps> = React.memo(
  ({
    hasWorkspace,
    workspaceName,
    platform = getPlatform(),
    version,
    onNewChat,
    onQuickOpen,
    onOpenTerminal,
    onOpenFolder,
    onOpenRecentFolder,
  }) => {
    const [recentWorkspaces] = useState<RecentWorkspace[]>(loadRecentWorkspaces);
    const key = (shortcut: string): string => formatShortcut(shortcut, platform);

    const firstAction: StartAction = hasWorkspace
      ? { label: "搜索并打开文件", Icon: McIcons.Search, shortcut: "Mod+P", run: onQuickOpen }
      : { label: "打开文件夹", Icon: McIcons.Folder, run: onOpenFolder };
    const actions: StartAction[] = [
      firstAction,
      // 不挂快捷键：Mod+L 是开合 AI 面板，不是新建对话
      { label: "新建 AI 对话", Icon: McIcons.MessagePlus, run: onNewChat },
      { label: "打开终端", Icon: McIcons.Terminal, shortcut: "Mod+J", run: onOpenTerminal },
    ];

    return (
      <div className="welcome">
        <div className="welcome-content">
          <header className="welcome-brand">
            <MindCodeLogo size={38} />
            <div className="welcome-brand-text">
              <div className="welcome-title-row">
                <h1 className="welcome-title">MindCode</h1>
                <span className="welcome-badge">AI-Native IDE</span>
              </div>
              <p className="welcome-subtitle" data-testid="welcome-subtitle">
                {hasWorkspace
                  ? `${workspaceName ?? "文件夹"} 已打开，还没有打开文件。`
                  : "打开一个文件夹，开始写代码。"}
              </p>
            </div>
          </header>

          <section className="welcome-section">
            <h2 className="welcome-section-title">开始</h2>
            <div className="welcome-list" data-testid="welcome-start">
              {actions.map(({ label, Icon, shortcut, run }) => (
                <button key={label} type="button" className="welcome-action" onClick={run}>
                  <Icon size={16} />
                  <span className="welcome-action-label">{label}</span>
                  {shortcut && <kbd className="mc-kbd">{key(shortcut)}</kbd>}
                </button>
              ))}
            </div>
          </section>

          {recentWorkspaces.length > 0 && (
            <section className="welcome-section">
              <h2 className="welcome-section-title">最近打开</h2>
              <div className="welcome-list">
                {recentWorkspaces.map((workspace) => (
                  <div
                    key={workspace.path}
                    className="welcome-action welcome-recent-item"
                    role="button"
                    tabIndex={0}
                    title={workspace.path}
                    onClick={() => onOpenRecentFolder(workspace.path)}
                    onKeyDown={(e) => e.key === "Enter" && onOpenRecentFolder(workspace.path)}
                  >
                    <McIcons.Folder size={16} />
                    <span className="welcome-recent-name">{workspace.name}</span>
                    <span className="welcome-recent-path">{shortenPath(workspace.path)}</span>
                    <span className="welcome-recent-time">
                      {formatTimeAgo(workspace.lastOpened)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <footer className="welcome-footer" data-testid="welcome-footer">
            <span className="welcome-hint">
              命令面板 <kbd className="mc-kbd">{key("Mod+Shift+P")}</kbd>
            </span>
            <span className="welcome-hint">
              行内编辑 <kbd className="mc-kbd">{key("Mod+K")}</kbd>
            </span>
            <span className="welcome-hint">
              终端 <kbd className="mc-kbd">{key("Mod+J")}</kbd>
            </span>
            {version && <span className="welcome-version">v{version}</span>}
          </footer>
        </div>
      </div>
    );
  },
);

WelcomePage.displayName = "WelcomePage";
