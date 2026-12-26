import React from "react";
import type { ContextItem } from "../../stores";
import { McIcons } from "../McIcons";
import { contextIcon } from "./aiIcons";
import "./ContextChip.css";

export type { ContextItem }; // 重新导出以保持向后兼容

interface ContextChipProps {
  item: ContextItem;
  onRemove: () => void;
}

/** 输入框里已引用的上下文：20px 高的小药丸 */
export const ContextChip: React.FC<ContextChipProps> = ({ item, onRemove }) => {
  const Icon = contextIcon(item.type);
  return (
    <div className={`ai-context-chip type-${item.type}${item.locked ? " locked" : ""}`}>
      <Icon size={12} />
      <span className="ai-context-chip-label" title={item.data?.path || item.label}>
        {item.label}
      </span>
      {!item.locked && (
        <button
          type="button"
          className="ai-context-chip-remove"
          onClick={onRemove}
          title="移除"
          aria-label={`移除 ${item.label}`}
        >
          <McIcons.Close size={10} />
        </button>
      )}
    </div>
  );
};
