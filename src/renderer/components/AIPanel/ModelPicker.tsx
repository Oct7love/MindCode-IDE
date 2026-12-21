import React, { useState, useRef, useEffect, useCallback, memo } from "react";
import ReactDOM from "react-dom";
import "./ModelPicker.css";
import { MODEL_CATALOG, PROVIDER_NAMES } from "@shared/models/catalog";

export interface ModelInfo {
  id: string;
  name: string;
  icon: string;
  desc: string;
  provider: string;
  toolCapable?: boolean;
}

/** 按型号名里的关键词选图标（不写死模型 ID，目录变了这里不用改） */
function iconFor(label: string): string {
  const icons: [string, string][] = [
    ["Fable", "✨"],
    ["Opus", "🧠"],
    ["Sonnet", "💡"],
    ["Haiku", "⚡"],
    ["Astra", "🌟"],
    ["Sol", "☀️"],
    ["Luna", "🌙"],
  ];
  return icons.find(([key]) => label.includes(key))?.[1] ?? "🤖";
}

// 模型清单来自统一的模型目录（src/shared/models/catalog.ts），这里只补上界面用的图标
export const MODELS: ModelInfo[] = MODEL_CATALOG.map((m) => ({
  id: m.id,
  name: m.label,
  icon: iconFor(m.label),
  desc: m.desc,
  provider: PROVIDER_NAMES[m.family],
  toolCapable: m.capabilities.tools,
}));

// 支持工具调用的模型列表
export const TOOL_CAPABLE_MODELS = MODELS.filter((m) => m.toolCapable).map((m) => m.id);

interface ModelPickerProps {
  model: string;
  onModelChange: (model: string) => void;
  whitelist?: string[];
  disabled?: boolean;
  compact?: boolean;
  isResizing?: boolean;
}

interface DropdownProps {
  anchorRef: React.RefObject<HTMLButtonElement>;
  models: ModelInfo[];
  current: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}

const Dropdown: React.FC<DropdownProps> = ({ anchorRef, models, current, onSelect, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);

  // 点击外部关闭
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        ref.current &&
        !ref.current.contains(e.target as Node) &&
        anchorRef.current &&
        !anchorRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };
    const escHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handler);
      document.addEventListener("keydown", escHandler);
    }, 10);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", escHandler);
    };
  }, [onClose, anchorRef]);

  // 计算位置：放在按钮上方，超出视口时右对齐
  const getStyle = (): React.CSSProperties => {
    if (!anchorRef.current) return {};
    const rect = anchorRef.current.getBoundingClientRect();
    const dropdownWidth = 320;
    const overflowRight = rect.left + dropdownWidth > window.innerWidth;
    return {
      position: "fixed",
      ...(overflowRight ? { right: window.innerWidth - rect.right } : { left: rect.left }),
      bottom: window.innerHeight - rect.top + 6,
      maxHeight: 350,
    };
  };

  return ReactDOM.createPortal(
    <div ref={ref} className="ai-model-dropdown" style={getStyle()} role="listbox">
      {models.map((m) => (
        <button
          key={m.id}
          className={`ai-model-option ${m.id === current ? "active" : ""}`}
          onClick={() => onSelect(m.id)}
          role="option"
          aria-selected={m.id === current}
        >
          <span className="ai-model-option-icon">{m.icon}</span>
          <div className="ai-model-option-info">
            <span className="ai-model-option-name">{m.name}</span>
            <span className="ai-model-option-desc">{m.desc}</span>
          </div>
          {m.id === current && (
            <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
              <path d="M13.78 4.22a.75.75 0 010 1.06l-7.25 7.25a.75.75 0 01-1.06 0L2.22 9.28a.75.75 0 011.06-1.06L6 10.94l6.72-6.72a.75.75 0 011.06 0z" />
            </svg>
          )}
        </button>
      ))}
    </div>,
    document.body,
  );
};

export const ModelPicker: React.FC<ModelPickerProps> = memo(
  ({ model, onModelChange, whitelist, disabled, compact, isResizing }) => {
    const [open, setOpen] = useState(false);
    const btnRef = useRef<HTMLButtonElement>(null);
    const models = whitelist ? MODELS.filter((m) => whitelist.includes(m.id)) : MODELS;
    const current = models.find((m) => m.id === model) || models[0];

    // 当父组件正在调整大小时，关闭下拉菜单
    useEffect(() => {
      if (isResizing && open) {
        setOpen(false);
      }
    }, [isResizing, open]);

    const handleToggle = useCallback(
      (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (disabled || isResizing) return;
        setOpen((prev) => !prev);
      },
      [disabled, isResizing],
    );

    const handleSelect = useCallback(
      (id: string) => {
        onModelChange(id);
        setOpen(false);
      },
      [onModelChange],
    );

    const handleClose = useCallback(() => setOpen(false), []);

    return (
      <div className="ai-model-picker">
        <button
          ref={btnRef}
          className={`ai-model-trigger ${disabled ? "disabled" : ""} ${open ? "active" : ""}`}
          onClick={handleToggle}
          disabled={disabled}
          type="button"
          aria-expanded={open}
          aria-haspopup="listbox"
        >
          <span className="ai-model-icon">{current.icon}</span>
          <span className="ai-model-name">
            {compact ? current.name.split(" ")[0] : current.name}
          </span>
          <svg
            className={`ai-model-chevron ${open ? "open" : ""}`}
            viewBox="0 0 16 16"
            width="12"
            height="12"
            fill="currentColor"
          >
            <path d="M4 6l4 4 4-4z" />
          </svg>
        </button>
        {open && (
          <Dropdown
            anchorRef={btnRef}
            models={models}
            current={model}
            onSelect={handleSelect}
            onClose={handleClose}
          />
        )}
      </div>
    );
  },
);
