/**
 * 断点列表
 */

import React from "react";
import type { Breakpoint } from "../../../core/debugger";
import { McIcons } from "../McIcons";

interface BreakpointsViewProps {
  breakpoints: Breakpoint[];
  onToggle: (breakpoint: Breakpoint) => void;
  onRemove: (breakpoint: Breakpoint) => void;
}

export const BreakpointsView: React.FC<BreakpointsViewProps> = ({
  breakpoints,
  onToggle,
  onRemove,
}) => {
  if (breakpoints.length === 0) return <div className="debug-state">还没有断点</div>;

  return (
    <div className="debug-list">
      {breakpoints.map((bp) => {
        const name = bp.file.split(/[/\\]/).pop();
        const where = `${name}:${bp.line}`;
        // 实心红点：已启用并且调试器确认了位置；其余情况是空心圆
        const live = bp.enabled && bp.verified;
        return (
          <div key={bp.id} className={`debug-breakpoint${bp.enabled ? "" : " disabled"}`}>
            <input
              type="checkbox"
              className="debug-breakpoint-checkbox"
              checked={bp.enabled}
              onChange={() => onToggle(bp)}
              aria-label={`启用断点 ${where}`}
            />
            <span
              className={`debug-breakpoint-dot${live ? " is-live" : ""}`}
              title={bp.enabled && !bp.verified ? "调试器还没有确认这个位置" : undefined}
            />
            <div className="debug-breakpoint-info">
              <div className="debug-breakpoint-location" title={bp.file}>
                <span className="debug-breakpoint-file">{name}</span>
                <span className="debug-breakpoint-line">:{bp.line}</span>
              </div>
              {bp.condition && <div className="debug-breakpoint-detail">条件：{bp.condition}</div>}
              {bp.hitCondition && (
                <div className="debug-breakpoint-detail">命中次数：{bp.hitCondition}</div>
              )}
              {bp.logMessage && (
                <div className="debug-breakpoint-detail">日志：{bp.logMessage}</div>
              )}
            </div>
            <button
              type="button"
              className="mc-icon-button"
              onClick={() => onRemove(bp)}
              title="删除断点"
              aria-label={`删除断点 ${where}`}
            >
              <McIcons.Close size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
