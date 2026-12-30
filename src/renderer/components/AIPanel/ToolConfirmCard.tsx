/**
 * ToolConfirmCard - 写文件、执行命令之前的确认，出现在对话流里那次调用的位置。
 *
 * 不是弹窗：等待期间可以翻看上文、去编辑器里核对，也可以继续打字。
 * 因此出现时不抢焦点——正在打字的人按下的空格或回车不能落在“允许”上。
 */
import React, { useEffect, useRef } from "react";
import type { WriteApproval } from "../../services/agentToolService";
import { McIcons } from "../McIcons";
import { requestAIInputFocus } from "./newConversation";
import "./ToolConfirmCard.css";

/** 正在等用户决定的那一次调用 */
export interface ToolConfirm {
  callId: string;
  onAllow: (approval?: WriteApproval) => void;
  onReject: () => void;
}

/** 卡片出现后这么多毫秒之内点“允许”不算：连点上一张卡片的人，还没来得及看这一张 */
const READ_TIME = 600;

interface ToolConfirmCardProps {
  confirm: ToolConfirm;
  title: string;
  allowLabel: string;
  blocked?: boolean;
  rejectLabel?: string;
  /** 点了允许、真正放行之前再核对一次；返回 false 表示要做的事变了，卡片留着重新问 */
  recheck?: () => Promise<boolean>;
  children?: React.ReactNode;
}

export const ToolConfirmCard: React.FC<ToolConfirmCardProps> = ({
  confirm,
  title,
  allowLabel,
  blocked,
  rejectLabel = "拒绝",
  recheck,
  children,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  /** 现在显示的内容是什么时候出现的 */
  const shownAt = useRef(performance.now());
  const checking = useRef(false);

  useEffect(() => {
    cardRef.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  /** 做完决定卡片就消失：焦点在它上面的话，先交给输入框，不能跟着一起消失 */
  const decide = (answer: () => void): void => {
    if (cardRef.current?.contains(document.activeElement)) requestAIInputFocus();
    answer();
  };

  const allow = async (): Promise<void> => {
    if (checking.current || performance.now() - shownAt.current < READ_TIME) return;
    if (recheck) {
      checking.current = true;
      const same = await recheck();
      checking.current = false;
      if (!cardRef.current) return; // 核对期间按了拒绝或停止，卡片已经不在了
      if (!same) {
        shownAt.current = performance.now();
        return;
      }
    }
    decide(confirm.onAllow);
  };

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
        decide(confirm.onReject);
      }}
    >
      <div className="tool-confirm-title">
        <McIcons.Warning size={14} />
        <span>{title}</span>
      </div>
      {children}
      {/* 用鼠标点按钮时不拿走焦点：正在编辑器里打字的人点完可以接着打 */}
      <div className="tool-confirm-actions" onMouseDown={(e) => e.preventDefault()}>
        <button type="button" className="mc-button" onClick={() => decide(confirm.onReject)}>
          {rejectLabel}
        </button>
        <button
          type="button"
          className="mc-button mc-button--primary"
          disabled={blocked}
          onClick={() => void allow()}
        >
          {allowLabel}
        </button>
      </div>
    </div>
  );
};
