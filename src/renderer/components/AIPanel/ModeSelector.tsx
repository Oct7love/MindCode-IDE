/**
 * 对话模式选择（Agent / Plan / Debug / Ask）：输入框工具栏里的一个无边框触发器加向上弹出的菜单。
 */
import React, { memo, useEffect, useRef, useState } from "react";
import type { AIMode } from "../../stores";
import { McIcons } from "../McIcons";
import { MODE_OPTIONS } from "./aiIcons";
import "./ModeSelector.css";

const descriptions: Record<AIMode, string> = {
  agent: "写入按权限审批，命令逐条确认",
  plan: "只读规划，拆分任务和验收步骤",
  debug: "先查证据，诊断命令逐条确认",
  chat: "只读问答，查阅代码和解释问题",
};

interface ModeSelectorProps {
  mode: AIMode;
  onChange: (mode: AIMode) => void;
  disabled?: boolean;
}

export const ModeSelector: React.FC<ModeSelectorProps> = memo(({ mode, onChange, disabled }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = MODE_OPTIONS.find((option) => option.mode === mode) ?? MODE_OPTIONS[0];

  const trigger = useRef<HTMLButtonElement>(null);
  const prefix = React.useId();
  const close = (): void => {
    setOpen(false);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>("[aria-checked=true]")?.focus();
    const onMouseDown = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      className="ai-mode-dropdown"
      ref={rootRef}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          e.preventDefault();
          close();
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        if (!open) {
          setOpen(true);
          return;
        }
        const items = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]"),
        );
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? items.length - 1
              : (i + items.length + (e.key === "ArrowDown" ? 1 : -1)) % items.length;
        items[next]?.focus();
      }}
    >
      <button
        type="button"
        className={`ai-mode-trigger${open ? " active" : ""}`}
        ref={trigger}
        title="对话模式"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <current.Icon size={14} />
        <span className="ai-mode-trigger-label">{current.label}</span>
        <McIcons.ChevronDown size={11} className="ai-mode-trigger-chevron" />
      </button>
      {open && (
        <div className="ai-mode-menu" role="menu" aria-label="对话模式">
          {MODE_OPTIONS.map(({ mode: value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={value === mode}
              aria-label={label}
              aria-describedby={prefix + value}
              tabIndex={-1}
              className={`ai-mode-option${value === mode ? " active" : ""}`}
              onClick={() => {
                onChange(value);
                close();
              }}
            >
              <Icon size={14} />
              <span className="ai-mode-copy">
                <span className="ai-mode-option-label">{label}</span>
                <span id={prefix + value}>{descriptions[value]}</span>
              </span>
              {value === mode && <McIcons.Check size={13} className="ai-mode-option-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

ModeSelector.displayName = "ModeSelector";
