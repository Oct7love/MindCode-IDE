/**
 * 调用栈列表
 */

import React from "react";
import type { StackFrame } from "../../../core/debugger";

interface CallStackViewProps {
  frames: StackFrame[];
  onFrameClick: (frame: StackFrame) => void;
}

export const CallStackView: React.FC<CallStackViewProps> = ({ frames, onFrameClick }) => {
  if (frames.length === 0) return <div className="debug-state">没有调用栈</div>;

  return (
    <div className="debug-list">
      {frames.map((frame, index) => (
        <button
          type="button"
          key={frame.id}
          className={`debug-frame${index === 0 ? " current" : ""}`}
          onClick={() => onFrameClick(frame)}
        >
          <span className="debug-frame-index">{index}</span>
          <span className="debug-frame-body">
            <span className="debug-frame-name">{frame.name}</span>
            <span className="debug-frame-location" title={frame.file}>
              <span className="debug-frame-file">{frame.file.split(/[/\\]/).pop()}</span>
              <span className="debug-frame-position">
                行 {frame.line}，列 {frame.column}
              </span>
            </span>
          </span>
        </button>
      ))}
    </div>
  );
};
