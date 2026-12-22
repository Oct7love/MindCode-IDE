import React, { useRef } from "react";
import { McIcons, type McIconProps } from "./McIcons";
import { Terminal, type TerminalHandle } from "./Terminal";
import { DiagnosticsPanel } from "./LSP";
import { MetricsDashboard } from "./MetricsDashboard";
import "./BottomPanel.css";

export type BottomPanelTab = "terminal" | "diagnostics" | "performance";

interface BottomPanelProps {
  height: number;
  activeTab: BottomPanelTab;
  workspacePath: string;
  isVisible: boolean;
  onTabChange: (tab: BottomPanelTab) => void;
  onClose: () => void;
  onResizeStart: (e: React.MouseEvent) => void;
  /** position：打开后定位到的行列（从 1 开始），点击“问题”里的条目时带上 */
  onOpenFile: (path: string, name: string, position?: { line: number; column: number }) => void;
}

const TABS: { id: BottomPanelTab; label: string; Icon: React.FC<McIconProps> }[] = [
  { id: "terminal", label: "终端", Icon: McIcons.Terminal },
  { id: "diagnostics", label: "问题", Icon: McIcons.Warning },
  { id: "performance", label: "性能", Icon: McIcons.Activity },
];

export const BottomPanel: React.FC<BottomPanelProps> = ({
  height,
  activeTab,
  workspacePath,
  isVisible,
  onTabChange,
  onClose,
  onResizeStart,
  onOpenFile,
}) => {
  const terminalRef = useRef<TerminalHandle>(null);

  return (
    <div className="bottom-panel" style={{ height }}>
      <div className="bottom-panel-resizer" onMouseDown={onResizeStart} />
      <div className="bottom-panel-tabs">
        <div className="bottom-panel-tablist" role="tablist" aria-label="底部面板">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className={`bottom-tab${activeTab === id ? " active" : ""}`}
              onClick={() => onTabChange(id)}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="bottom-panel-actions">
          {activeTab === "terminal" && (
            <button
              type="button"
              className="mc-icon-button"
              data-testid="bottom-panel-clear"
              title="清空终端"
              aria-label="清空终端"
              onClick={() => terminalRef.current?.clear()}
            >
              <McIcons.Trash size={14} />
            </button>
          )}
          <button
            type="button"
            className="mc-icon-button"
            data-testid="bottom-panel-close"
            title="关闭面板"
            aria-label="关闭面板"
            onClick={onClose}
          >
            <McIcons.Close size={14} />
          </button>
        </div>
      </div>
      <div className="bottom-panel-content">
        {/* 终端一直挂着，只是在别的页签下隐藏：切走再切回，输出和命令历史都还在 */}
        <div className="bottom-panel-pane" hidden={activeTab !== "terminal"}>
          <Terminal
            ref={terminalRef}
            workspacePath={workspacePath}
            isVisible={isVisible && activeTab === "terminal"}
          />
        </div>
        {activeTab === "diagnostics" && (
          <DiagnosticsPanel
            workspaceRoot={workspacePath}
            onJumpToLocation={(file, line, column) =>
              onOpenFile(file, file.split(/[/\\]/).pop() || file, { line, column })
            }
          />
        )}
        {activeTab === "performance" && <MetricsDashboard />}
      </div>
    </div>
  );
};
