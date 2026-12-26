/**
 * 对话模式选择（Agent / Plan / Debug / Ask）：输入框工具栏里的一个无边框触发器加向上弹出的菜单。
 */
import React, { memo, useEffect, useRef, useState } from "react";
import type { AIMode } from "../../stores";
import { McIcons } from "../McIcons";
import { MODE_OPTIONS } from "./aiIcons";
import "./ModeSelector.css";

interface ModeSelectorProps {
  mode: AIMode;
  onChange: (mode: AIMode) => void;
  disabled?: boolean;
}

export const ModeSelector: React.FC<ModeSelectorProps> = memo(({ mode, onChange, disabled }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = MODE_OPTIONS.find((option) => option.mode === mode) ?? MODE_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="ai-mode-dropdown" ref={rootRef}>
      <button
        type="button"
        className={`ai-mode-trigger${open ? " active" : ""}`}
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
              className={`ai-mode-option${value === mode ? " active" : ""}`}
              onClick={() => {
                onChange(value);
                setOpen(false);
              }}
            >
              <Icon size={14} />
              <span className="ai-mode-option-label">{label}</span>
              {value === mode && <McIcons.Check size={13} className="ai-mode-option-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

ModeSelector.displayName = "ModeSelector";
