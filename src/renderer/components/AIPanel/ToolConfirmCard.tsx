/**
 * ToolConfirmCard - 写文件、执行命令之前的确认，出现在对话流里那次调用的位置。
 *
 * 不是弹窗：等待期间可以翻看上文、去编辑器里核对，也可以继续打字。
 * 因此出现时不抢焦点——正在打字的人按下的空格或回车不能落在“允许”上。
 */
import React, { useLayoutEffect, useRef } from "react";
import { McIcons } from "../McIcons";
import { requestAIInputFocus } from "./newConversation";
import "./ToolConfirmCard.css";

/** 正在等用户决定的那一次调用 */
export interface ToolConfirm {
  callId: string;
  onAllow: () => void;
  onReject: () => void;
}

interface ToolConfirmCardProps {
  confirm: ToolConfirm;
  title: string;
  allowLabel: string;
  children?: React.ReactNode;
}

export const ToolConfirmCard: React.FC<ToolConfirmCardProps> = ({
  confirm,
  title,
  allowLabel,
  children,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);

  // 用 layout effect：清理时卡片还在文档里，才知道焦点是不是在它上面
  useLayoutEffect(() => {
    const card = cardRef.current;
    card?.scrollIntoView?.({ block: "nearest" });
    return () => {
      if (card?.contains(document.activeElement)) requestAIInputFocus();
    };
  }, []);

  return (
    <div
      ref={cardRef}
      className="tool-confirm"
      role="group"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // 焦点在卡片上时，Esc 只拒绝这一次；输入框里的 Esc 仍是停止整个回复
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        confirm.onReject();
      }}
    >
      <div className="tool-confirm-title">
        <McIcons.Warning size={14} />
        <span>{title}</span>
      </div>
      {children}
      <div className="tool-confirm-actions">
        <button type="button" className="mc-button" onClick={confirm.onReject}>
          拒绝
        </button>
        <button type="button" className="mc-button mc-button--primary" onClick={confirm.onAllow}>
          {allowLabel}
        </button>
      </div>
    </div>
  );
};
