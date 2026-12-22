/**
 * ConfirmDialog - 工具执行前的确认（写文件、执行终端命令）
 */
import React, { memo, useEffect } from "react";
import type { ToolCallStatus } from "../../stores";
import { McIcons } from "../McIcons";
import { toolLabel } from "./aiIcons";

interface ConfirmDialogProps {
  call: ToolCallStatus;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = memo(({ call, onConfirm, onCancel }) => {
  // Esc 等于取消
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div className="unified-confirm-overlay">
      <div className="unified-confirm-dialog" role="alertdialog" aria-label="确认执行">
        <div className="unified-confirm-title">
          <McIcons.Warning size={14} />
          <span>确认执行</span>
        </div>
        <div className="unified-confirm-tool">{toolLabel(call.name)}</div>
        <pre className="unified-confirm-args">{JSON.stringify(call.args, null, 2)}</pre>
        <div className="unified-confirm-actions">
          <button type="button" className="mc-button" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="mc-button mc-button--primary primary"
            onClick={onConfirm}
          >
            确认
          </button>
        </div>
      </div>
    </div>
  );
});

ConfirmDialog.displayName = "ConfirmDialog";
