/**
 * QueueIndicator - 回复还没结束时继续发送的消息会排队，这里显示排了几条
 */
import React, { memo } from "react";
import { McIcons } from "../McIcons";

interface QueueIndicatorProps {
  count: number;
  onClear: () => void;
}

export const QueueIndicator: React.FC<QueueIndicatorProps> = memo(({ count, onClear }) => {
  if (count === 0) return null;

  return (
    <div className="unified-queue-indicator">
      <McIcons.History size={12} />
      <span className="unified-queue-text">{count} 条消息排队中</span>
      <button
        type="button"
        className="unified-queue-clear"
        onClick={onClear}
        title="清空队列"
        aria-label="清空队列"
      >
        <McIcons.Close size={11} />
      </button>
    </div>
  );
});

QueueIndicator.displayName = "QueueIndicator";
