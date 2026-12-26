/**
 * 调试工具行：没有会话时是“开始调试”（面板里唯一的启动按钮），有会话时是继续 / 暂停、单步、重启、停止；最右边是刷新。
 * 提示里不写快捷键：这些操作还没有绑定按键（F5 只是打开本面板，F11 是全屏）。
 */

import React from "react";
import type { DebugSessionInfo } from "@shared/types/ipc";
import { McIcons, type McIconProps } from "../McIcons";

interface DebugToolbarProps {
  session: DebugSessionInfo | null;
  starting: boolean;
  onStart: () => void;
  onContinue: () => void;
  onPause: () => void;
  onStepOver: () => void;
  onStepInto: () => void;
  onStepOut: () => void;
  onStop: () => void;
  onRestart: () => void;
  onRefresh: () => void;
}

interface ToolButtonProps {
  label: string;
  icon: React.FC<McIconProps>;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  size?: number;
}

const ToolButton: React.FC<ToolButtonProps> = ({
  label,
  icon: Icon,
  onClick,
  disabled,
  className,
  size = 16,
}) => (
  <button
    type="button"
    className={className ? `mc-icon-button ${className}` : "mc-icon-button"}
    onClick={onClick}
    disabled={disabled}
    title={label}
    aria-label={label}
  >
    <Icon size={size} />
  </button>
);

export const DebugToolbar: React.FC<DebugToolbarProps> = ({
  session,
  starting,
  onStart,
  onContinue,
  onPause,
  onStepOver,
  onStepInto,
  onStepOut,
  onStop,
  onRestart,
  onRefresh,
}) => {
  const isRunning = session?.state === "running";
  const isPaused = session?.state === "paused";

  return (
    <div className="debug-toolbar">
      {session ? (
        <>
          {isPaused ? (
            <ToolButton label="继续" icon={McIcons.Play} onClick={onContinue} />
          ) : (
            <ToolButton label="暂停" icon={McIcons.Pause} onClick={onPause} disabled={!isRunning} />
          )}
          <ToolButton
            label="单步跳过"
            icon={McIcons.StepOver}
            onClick={onStepOver}
            disabled={!isPaused}
          />
          <ToolButton
            label="单步进入"
            icon={McIcons.StepInto}
            onClick={onStepInto}
            disabled={!isPaused}
          />
          <ToolButton
            label="单步跳出"
            icon={McIcons.StepOut}
            onClick={onStepOut}
            disabled={!isPaused}
          />
          <span className="debug-toolbar-separator" />
          <ToolButton label="重启" icon={McIcons.Restart} onClick={onRestart} />
          <ToolButton label="停止" icon={McIcons.Stop} onClick={onStop} className="debug-stop" />
        </>
      ) : (
        <button
          type="button"
          className="mc-button mc-button--primary"
          onClick={onStart}
          disabled={starting}
        >
          {starting ? "正在启动…" : "开始调试"}
        </button>
      )}
      <ToolButton
        label="刷新"
        icon={McIcons.Refresh}
        onClick={onRefresh}
        className="debug-refresh"
        size={14}
      />
    </div>
  );
};
