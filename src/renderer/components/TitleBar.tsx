/**
 * TitleBar — 自绘的 36px 标题栏。
 *
 * macOS 保留系统红绿灯（左侧留出 72px），不画窗口按钮和菜单按钮；
 * Windows / Linux 没有系统标题栏，由这里画应用菜单按钮和最小化 / 最大化 / 关闭。
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { MindCodeLogo } from "./MindCodeLogo";
import { McIcons } from "./McIcons";
import {
  formatShortcut,
  getPlatform,
  macTrafficLightInset,
  type Platform,
} from "../utils/platform";
import "./TitleBar.css";

interface TitleBarProps {
  workspaceName?: string;
  /** 默认取当前平台；测试里显式传入 */
  platform?: Platform;
  sidebarVisible: boolean;
  bottomPanelVisible: boolean;
  aiVisible: boolean;
  aiBusy?: boolean;
  onToggleSidebar: () => void;
  onToggleBottomPanel: () => void;
  onToggleAI: () => void;
  onSearchClick: () => void;
}

const readMacInset = (): number => macTrafficLightInset(window.electronAPI?.getZoomFactor?.());

const WindowControls: React.FC = () => {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    const sync = async (): Promise<void> => {
      const maximized = await window.electronAPI?.isMaximized?.();
      setIsMaximized(Boolean(maximized));
    };
    void sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);

  return (
    <div className="window-controls" data-testid="window-controls">
      <button
        type="button"
        className="window-control"
        data-testid="window-minimize"
        title="最小化"
        aria-label="最小化"
        onClick={() => window.electronAPI?.minimizeWindow?.()}
      >
        <McIcons.WindowMinimize />
      </button>
      <button
        type="button"
        className="window-control"
        data-testid="window-maximize"
        title={isMaximized ? "还原" : "最大化"}
        aria-label={isMaximized ? "还原" : "最大化"}
        onClick={() => window.electronAPI?.maximizeWindow?.()}
      >
        {isMaximized ? <McIcons.WindowRestore /> : <McIcons.WindowMaximize />}
      </button>
      <button
        type="button"
        className="window-control window-control--close"
        data-testid="window-close"
        title="关闭"
        aria-label="关闭"
        onClick={() => window.electronAPI?.closeWindow?.()}
      >
        <McIcons.WindowClose />
      </button>
    </div>
  );
};

export const TitleBar: React.FC<TitleBarProps> = ({
  workspaceName,
  platform = getPlatform(),
  sidebarVisible,
  bottomPanelVisible,
  aiVisible,
  aiBusy,
  onToggleSidebar,
  onToggleBottomPanel,
  onToggleAI,
  onSearchClick,
}) => {
  const isMac = platform === "mac";
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  const handleMenuClick = useCallback((): void => {
    const rect = menuBtnRef.current?.getBoundingClientRect();
    if (rect) window.electronAPI?.showAppMenu?.(Math.round(rect.left), Math.round(rect.bottom));
  }, []);

  // 有工作区时是文件搜索；没有工作区时没有文件可搜，入口打开的是命令列表
  const searchLabel = workspaceName ? `搜索 ${workspaceName}` : "命令面板";
  const searchShortcut = formatShortcut(workspaceName ? "Mod+P" : "Mod+Shift+P", platform);

  // macOS：左侧给系统红绿灯留位置，随页面的原生缩放调整（缩放变化会触发 resize）
  const [macInset, setMacInset] = useState(readMacInset);
  useEffect(() => {
    if (!isMac) return;
    const sync = (): void => setMacInset(readMacInset());
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [isMac]);

  return (
    <header className={`titlebar${isMac ? " titlebar--mac" : ""}`} data-testid="titlebar">
      <div className="titlebar-left" style={isMac ? { paddingLeft: macInset } : undefined}>
        <MindCodeLogo size={17} className="titlebar-logo" />
        {!isMac && (
          <button
            ref={menuBtnRef}
            type="button"
            className="titlebar-button"
            data-testid="titlebar-menu"
            title="应用菜单"
            aria-label="应用菜单"
            onClick={handleMenuClick}
          >
            <McIcons.Menu size={16} />
          </button>
        )}
        <span className="titlebar-workspace">{workspaceName ?? "MindCode"}</span>
      </div>

      <button
        type="button"
        className="titlebar-search"
        data-testid="titlebar-search"
        title={`${workspaceName ? "搜索文件" : "命令面板"} (${searchShortcut})`}
        onClick={onSearchClick}
      >
        <McIcons.Search size={13.5} />
        <span className="titlebar-search-label">{searchLabel}</span>
        <kbd className="titlebar-kbd">{searchShortcut}</kbd>
      </button>

      <div className="titlebar-right">
        <button
          type="button"
          className="titlebar-button"
          data-testid="titlebar-toggle-sidebar"
          title={`切换侧栏 (${formatShortcut("Mod+B", platform)})`}
          aria-label="切换侧栏"
          aria-pressed={sidebarVisible}
          onClick={onToggleSidebar}
        >
          <McIcons.PanelLeft size={16} />
        </button>
        <button
          type="button"
          className="titlebar-button"
          data-testid="titlebar-toggle-panel"
          title={`切换底部面板 (${formatShortcut("Mod+J", platform)})`}
          aria-label="切换底部面板"
          aria-pressed={bottomPanelVisible}
          onClick={onToggleBottomPanel}
        >
          <McIcons.PanelBottom size={16} />
        </button>
        <button
          type="button"
          className="titlebar-button titlebar-button--ai"
          data-testid="titlebar-toggle-ai"
          title={`切换 AI 面板 (${formatShortcut("Mod+L", platform)})`}
          aria-label={aiBusy && !aiVisible ? "切换 AI 面板，正在生成" : "切换 AI 面板"}
          aria-pressed={aiVisible}
          onClick={onToggleAI}
        >
          <McIcons.PanelRight size={16} />
          {aiBusy && !aiVisible && <span className="titlebar-task-dot" aria-hidden="true" />}
        </button>
        {!isMac && <WindowControls />}
      </div>
    </header>
  );
};

export default TitleBar;
