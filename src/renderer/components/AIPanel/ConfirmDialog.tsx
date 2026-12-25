/**
 * ConfirmDialog - 工具执行前的确认（写文件、执行终端命令）
 *
 * 是模态框：打开时接管焦点，同一容器里的消息区与输入区在此期间不可操作。
 * 否则键盘可以绕到背景里差异块的“应用”，不经确认、不留检查点就把文件写进磁盘。
 */
import React, { memo, useEffect, useRef } from "react";
import type { ToolCallStatus } from "../../stores";
import { McIcons } from "../McIcons";
import { toolLabel } from "./aiIcons";

interface ConfirmDialogProps {
  call: ToolCallStatus;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = memo(({ call, onConfirm, onCancel }) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // 接管焦点并让背景失效；关闭时恢复，并把焦点还给原来的元素
  useEffect(() => {
    const overlay = overlayRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const background = overlay?.parentElement
      ? Array.from(overlay.parentElement.children).filter(
          (el) => el !== overlay && !el.hasAttribute("inert"),
        )
      : [];
    for (const el of background) el.setAttribute("inert", "");
    // 用户正在编辑器里打字时不抢焦点，否则下一个空格或回车会按在“取消”上
    const elsewhere =
      previous && previous !== document.body && !overlay?.parentElement?.contains(previous);
    if (!elsewhere) cancelRef.current?.focus();
    return () => {
      for (const el of background) el.removeAttribute("inert");
      if (!elsewhere && previous?.isConnected) previous.focus();
    };
  }, []);

  // Esc 等于取消。在捕获阶段拦下：这次按键不再传给背景里“按 Esc 停止生成”的处理，
  // 所以 Esc 和点“取消”是一回事——只取消这一次调用
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      // 编辑器等别处的 Esc（例如关掉补全列表）不归这里管
      const target = e.target;
      const inPanel =
        !(target instanceof HTMLElement) ||
        target === document.body ||
        overlayRef.current?.parentElement?.contains(target);
      if (!inPanel) return;
      e.stopPropagation();
      e.preventDefault();
      onCancel();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);

  /** Tab 在框内的按钮之间循环 */
  const trapTab = (e: React.KeyboardEvent): void => {
    if (e.key !== "Tab") return;
    const buttons = Array.from(dialogRef.current?.querySelectorAll("button") ?? []);
    if (buttons.length === 0) return;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="unified-confirm-overlay" ref={overlayRef}>
      <div
        ref={dialogRef}
        className="unified-confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label="确认执行"
        onKeyDown={trapTab}
      >
        <div className="unified-confirm-title">
          <McIcons.Warning size={14} />
          <span>确认执行</span>
        </div>
        <div className="unified-confirm-tool">{toolLabel(call.name)}</div>
        <pre className="unified-confirm-args">{JSON.stringify(call.args, null, 2)}</pre>
        <div className="unified-confirm-actions">
          <button ref={cancelRef} type="button" className="mc-button" onClick={onCancel}>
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
