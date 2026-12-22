import React, { useState, useEffect, useCallback } from "react";
import type { SettingValue } from "../../shared/types/ipc";
import {
  DEFAULT_FAST_MODEL,
  MODEL_CATALOG,
  isInlineCompletionAvailable,
} from "../../shared/models/catalog";
import "./SettingsView.css";

interface SettingItem {
  id: string;
  label: string;
  desc: string;
  type: "toggle" | "select" | "number";
  cat: string;
  value: SettingValue;
  opts?: { label: string; value: string }[];
}

/** 分类的显示名；设置键名与分类键保持英文，只有显示用中文 */
const CATEGORY_LABELS: Record<string, string> = {
  AI: "AI",
  Editor: "编辑器",
  Indexing: "索引",
  Git: "Git",
};

const ITEMS: SettingItem[] = [
  {
    id: "completion.enabled",
    label: "代码补全",
    desc: "输入时由 AI 给出行内补全建议",
    type: "toggle",
    cat: "AI",
    value: false,
  },
  {
    id: "completion.model",
    label: "补全模型",
    desc: "用于行内补全的模型",
    type: "select",
    cat: "AI",
    value: DEFAULT_FAST_MODEL,
    opts: MODEL_CATALOG.map((m) => ({ label: m.label, value: m.id })),
  },
  {
    id: "completion.debounceMs",
    label: "补全延迟（毫秒）",
    desc: "停止输入多久后请求补全",
    type: "number",
    cat: "AI",
    value: 150,
  },
  {
    id: "editor.fontSize",
    label: "字号",
    desc: "编辑器字号，单位为像素",
    type: "number",
    cat: "Editor",
    value: 14,
  },
  {
    id: "editor.tabSize",
    label: "Tab 宽度",
    desc: "一个 Tab 相当于几个空格",
    type: "number",
    cat: "Editor",
    value: 2,
  },
  {
    id: "editor.wordWrap",
    label: "自动换行",
    desc: "长行在编辑器边缘折行显示",
    type: "toggle",
    cat: "Editor",
    value: false,
  },
  {
    id: "editor.minimap",
    label: "小地图",
    desc: "在编辑器右侧显示代码缩略图",
    type: "toggle",
    cat: "Editor",
    value: true,
  },
  {
    id: "editor.lineNumbers",
    label: "行号",
    desc: "在编辑器左侧显示行号",
    type: "toggle",
    cat: "Editor",
    value: true,
  },
  {
    id: "index.autoIndex",
    label: "自动索引",
    desc: "打开工作区时自动建立代码索引",
    type: "toggle",
    cat: "Indexing",
    value: true,
  },
  {
    id: "review.autoReview",
    label: "自动审查",
    desc: "提交前先由 AI 审查改动",
    type: "toggle",
    cat: "Git",
    value: false,
  },
];

/** 行内补全不开放时，隐藏补全相关的设置项 */
function visibleItems(): SettingItem[] {
  return isInlineCompletionAvailable()
    ? ITEMS
    : ITEMS.filter((item) => !item.id.startsWith("completion."));
}

export const SettingsView: React.FC<{ workspacePath?: string | null }> = () => {
  const [items, setItems] = useState<SettingItem[]>(visibleItems);
  const [filter, setFilter] = useState("");
  const [activeCat, setActiveCat] = useState("");

  useEffect(() => {
    visibleItems().forEach(async (s) => {
      try {
        const v = await window.mindcode?.settings?.get?.(s.id);
        if (v !== undefined && v !== null) {
          setItems((prev) => prev.map((i) => (i.id === s.id ? { ...i, value: v } : i)));
        }
      } catch {
        /* ignore */
      }
    });
  }, []);

  const save = useCallback(async (id: string, val: SettingValue) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, value: val } : i)));
    try {
      await window.mindcode?.settings?.set?.(id, val);
    } catch (e) {
      console.warn("[Settings] Save failed:", id, e);
    }
  }, []);

  const cats = Array.from(new Set(items.map((s) => s.cat)));
  const shown = items.filter((s) => {
    if (filter)
      return (s.label + " " + s.desc + " " + s.id).toLowerCase().includes(filter.toLowerCase());
    if (activeCat) return s.cat === activeCat;
    return true;
  });

  return (
    <div className="settings-view">
      <input
        type="search"
        className="settings-search"
        value={filter}
        placeholder="搜索设置"
        aria-label="搜索设置"
        onChange={(e) => {
          setFilter(e.target.value);
          setActiveCat("");
        }}
      />

      <div className="settings-cats" role="group" aria-label="分类">
        <CatBtn
          label="全部"
          active={!activeCat && !filter}
          onClick={() => {
            setActiveCat("");
            setFilter("");
          }}
        />
        {cats.map((c) => (
          <CatBtn
            key={c}
            label={CATEGORY_LABELS[c] ?? c}
            active={activeCat === c}
            onClick={() => {
              setActiveCat(c);
              setFilter("");
            }}
          />
        ))}
      </div>

      <div className="settings-list">
        {shown.length === 0 && <div className="settings-empty">没有匹配的设置</div>}
        {shown.map((s) => (
          <div key={s.id} className="settings-item">
            <div className="settings-item-text">
              <div className="settings-item-label">{s.label}</div>
              <div className="settings-item-desc">{s.desc}</div>
              <div className="settings-item-key">{s.id}</div>
            </div>
            <SettingControl item={s} onSave={save} />
          </div>
        ))}
      </div>
    </div>
  );
};

const CatBtn: React.FC<{ label: string; active: boolean; onClick: () => void }> = ({
  label,
  active,
  onClick,
}) => (
  <button type="button" className="settings-cat" aria-pressed={active} onClick={onClick}>
    {label}
  </button>
);

const SettingControl: React.FC<{
  item: SettingItem;
  onSave: (id: string, val: SettingValue) => void;
}> = ({ item, onSave }) => {
  if (item.type === "toggle") {
    return (
      <button
        type="button"
        role="switch"
        className="mc-switch"
        aria-checked={Boolean(item.value)}
        aria-label={item.label}
        onClick={() => onSave(item.id, !item.value)}
      />
    );
  }

  if (item.type === "select") {
    return (
      <select
        className="settings-select"
        aria-label={item.label}
        value={String(item.value ?? "")}
        onChange={(e) => onSave(item.id, e.target.value)}
      >
        {(item.opts || []).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  return (
    <input
      type="number"
      className="settings-number"
      aria-label={item.label}
      value={String(item.value ?? "")}
      onChange={(e) => onSave(item.id, parseInt(e.target.value) || 0)}
    />
  );
};
