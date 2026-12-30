import React, { useState, useRef, useEffect, useCallback, memo } from "react";
import ReactDOM from "react-dom";
import "./ModelPicker.css";
import { MODEL_CATALOG, PROVIDER_NAMES, type ModelFamily } from "@shared/models/catalog";
import { McIcons } from "../McIcons";
import { manageProviders, useProviderStore } from "../../stores/useProviderStore";
import { ModelGlyph } from "./ModelGlyph";

export interface ModelInfo {
  id: string;
  name: string;
  /** 模型家族，决定名称前的几何标记 */
  family: ModelFamily;
  desc: string;
  provider: string;
  host?: string;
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

  function markOverflow(list: HTMLElement): void {
    const menu = list.parentElement;
    menu?.toggleAttribute("data-more-above", list.scrollTop > 1);
    menu?.toggleAttribute(
      "data-more-below",
      list.scrollHeight - list.clientHeight - list.scrollTop > 1,
    );
  }

  // 首屏只展示完整选项，按实际行高给分组标题与底栏留足空间。
  React.useLayoutEffect(() => {
    const list = ref.current?.querySelector<HTMLElement>('[role="listbox"]');
    if (!list) return;
    list.style.maxHeight = "";
    if (list.scrollHeight <= list.clientHeight) return markOverflow(list);
    const top = list.getBoundingClientRect().top - list.scrollTop;
    let height = 0;
    for (const option of list.querySelectorAll('[role="option"]')) {
      const bottom = option.getBoundingClientRect().bottom - top;
      if (bottom > list.clientHeight) break;
      height = bottom;
    }
    if (height) list.style.maxHeight = Math.ceil(height) + "px";
    markOverflow(list);
  }, [models]);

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
    const dismissOnBlur = (e: FocusEvent): void => {
      if (
        e.target instanceof Node &&
        !ref.current?.contains(e.target) &&
        !anchorRef.current?.contains(e.target)
      )
        onClose();
    };
    const escHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        anchorRef.current?.focus();
      }
    };

    ref.current?.querySelector<HTMLButtonElement>(".active,button[aria-selected=true]")?.focus();
    if (!ref.current?.contains(document.activeElement))
      ref.current?.querySelector("button")?.focus();
    document.addEventListener("keydown", escHandler);
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handler);
      document.addEventListener("focusin", dismissOnBlur);
    }, 10);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("focusin", dismissOnBlur);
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
      maxHeight: Math.min(548, rect.top - 12),
    };
  };

  const groups = new Map<string, ModelInfo[]>();
  for (const model of models) {
    const group = groups.get(model.provider);
    if (group) group.push(model);
    else groups.set(model.provider, [model]);
  }

  return ReactDOM.createPortal(
    <div
      ref={ref}
      className="ai-model-dropdown"
      style={getStyle()}
      onKeyDown={(e) => {
        if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
        e.preventDefault();
        // 方向键只移动模型焦点，Tab 仍可到达管理入口。
        const options = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')];
        const index = options.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          e.key === "ArrowUp"
            ? index <= 0
              ? options.length - 1
              : index - 1
            : (index + 1) % options.length;
        options[next]?.focus();
      }}
    >
      <div
        className="mc-scroll"
        role="listbox"
        aria-label="模型"
        onScroll={(e) => markOverflow(e.currentTarget)}
      >
        {Array.from(groups, ([provider, choices]) => (
          <div key={provider} role="group" aria-label={provider}>
            <div className="ai-model-group" title={[provider, choices[0].host].join(" · ")}>
              {provider}
            </div>
            {choices.map((m) => (
              <button
                key={m.id}
                className={`ai-model-option ${m.id === current ? "active" : ""}`}
                onClick={() => onSelect(m.id)}
                role="option"
                aria-selected={m.id === current}
                title={[m.name, m.provider, m.host].join(" · ")}
                aria-label={m.name + " · " + m.provider}
              >
                <div className="ai-model-option-info">
                  <span className="ai-model-option-name">{m.name}</span>
                  <span className="ai-model-option-desc">{m.desc}</span>
                </div>
                {m.id === current && <McIcons.Check size={14} className="ai-model-option-check" />}
              </button>
            ))}
          </div>
        ))}
      </div>
      <button
        className="ai-model-option ai-model-manage"
        onClick={() => {
          onClose();
          manageProviders();
        }}
      >
        <McIcons.Settings size={14} />
        管理供应商
        <span className="ai-model-total" aria-hidden="true">
          共 {models.length} 个模型
        </span>
      </button>
    </div>,
    document.body,
  );
};

export const ModelPicker: React.FC<ModelPickerProps> = memo(
  ({ model, onModelChange, whitelist, disabled, isResizing }) => {
    const [open, setOpen] = useState(false);
    const btnRef = useRef<HTMLButtonElement>(null);
    const { rows, options, loaded, error } = useProviderStore();
    const models = whitelist ? options.filter((m) => whitelist.includes(m.id)) : options;
    const current = models.find((m) => m.id === model);
    const showSource = !!current && (rows.length > 1 || !!whitelist);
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
        btnRef.current?.focus();
        setOpen(false);
      },
      [onModelChange],
    );

    const handleClose = useCallback(() => setOpen(false), []);

    if (!models.length)
      return (
        <button
          type="button"
          className="ai-model-trigger"
          disabled={!loaded && !error}
          onClick={() => manageProviders()}
        >
          <McIcons.Settings size={13} />
          <span className="ai-model-name">
            {error
              ? "管理供应商"
              : !loaded
                ? "加载模型…"
                : rows.length
                  ? "管理供应商"
                  : "添加供应商"}
          </span>
        </button>
      );
    return (
      <div className="ai-model-picker">
        <button
          ref={btnRef}
          className={`ai-model-trigger ${showSource ? "ai-model-with-source" : ""} ${disabled ? "disabled" : ""} ${open ? "active" : ""}`}
          onClick={handleToggle}
          disabled={disabled}
          type="button"
          title={current ? [current.name, current.provider, current.host].join(" · ") : "选择模型"}
          aria-label={
            current ? [current.name, current.provider, current.host].join(" · ") : "选择模型"
          }
          aria-expanded={open}
          aria-haspopup="listbox"
        >
          {current && <ModelGlyph family={current.family} size={13} />}
          <span className="ai-model-selection">
            <span className="ai-model-name">{current?.name ?? "选择模型"}</span>
            {showSource && <span className="ai-selected-provider">{current.provider}</span>}
          </span>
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
