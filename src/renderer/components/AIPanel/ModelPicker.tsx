import React, { useState, useRef, useEffect, useCallback, memo } from "react";
import ReactDOM from "react-dom";
import "./ModelPicker.css";
import { MODEL_CATALOG, PROVIDER_NAMES, type ModelFamily } from "@shared/models/catalog";
import { McIcons } from "../McIcons";
import { ModelGlyph } from "./ModelGlyph";

export interface ModelInfo {
  id: string;
  name: string;
  /** 模型家族，决定名称前的几何标记 */
  family: ModelFamily;
  desc: string;
  provider: string;
  toolCapable?: boolean;
}

/** 下拉层的宽度（规格：240–268px） */
const DROPDOWN_WIDTH = 268;

// 模型清单来自统一的模型目录（src/shared/models/catalog.ts）
export const MODELS: ModelInfo[] = MODEL_CATALOG.map((m) => ({
  id: m.id,
  name: m.label,
  family: m.family,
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
  /** 已不起作用：触发器总是显示完整型号名，太长时省略 */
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
    const dropdownWidth = DROPDOWN_WIDTH;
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
      {models.map((m, i) => (
        <React.Fragment key={m.id}>
          {/* 换了厂商就隔开；厂商名已经在型号里，不用每行再画同一个标记 */}
          {i > 0 && models[i - 1].family !== m.family && (
            <div className="ai-model-separator" role="separator" />
          )}
          <button
            className={`ai-model-option ${m.id === current ? "active" : ""}`}
            onClick={() => onSelect(m.id)}
            role="option"
            aria-selected={m.id === current}
          >
            <div className="ai-model-option-info">
              <span className="ai-model-option-name">{m.name}</span>
              <span className="ai-model-option-desc">{m.desc}</span>
            </div>
            {m.id === current && <McIcons.Check size={14} className="ai-model-option-check" />}
          </button>
        </React.Fragment>
      ))}
    </div>,
    document.body,
  );
};

export const ModelPicker: React.FC<ModelPickerProps> = memo(
  ({ model, onModelChange, whitelist, disabled, isResizing }) => {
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
          title={`模型：${current.name}`}
          aria-expanded={open}
          aria-haspopup="listbox"
        >
          <ModelGlyph family={current.family} size={13} />
          <span className="ai-model-name">{current.name}</span>
          <McIcons.ChevronDown size={11} className={`ai-model-chevron${open ? " open" : ""}`} />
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
