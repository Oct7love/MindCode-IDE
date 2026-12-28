import React, { useState, useEffect, useRef } from "react";
import { McIcons } from "./McIcons";

import { SUPPORTED_ENCODINGS as ENCODINGS, type EncodingId } from "../../shared/types/encoding";

interface EncodingPickerProps {
  currentEncoding: string;
  onSelect: (encoding: EncodingId) => void;
  onReopen?: (encoding: EncodingId) => void;
}

export const EncodingPicker: React.FC<EncodingPickerProps> = ({
  currentEncoding,
  onSelect,
  onReopen,
}) => {
  const [reopen, setReopen] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // 点击外部关闭
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
    };
    if (isOpen) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const filtered = ENCODINGS.filter(
    (e) =>
      e.label.toLowerCase().includes(filter.toLowerCase()) ||
      e.id.toLowerCase().includes(filter.toLowerCase()) ||
      e.aliases.some((alias) => alias.includes(filter.toLowerCase())),
  );
  const current =
    ENCODINGS.find((e) => e.id === currentEncoding)?.label || currentEncoding.toUpperCase();

  return (
    <div
      ref={ref}
      className="encoding-picker"
      onKeyDown={(e) => e.key === "Escape" && setIsOpen(false)}
    >
      <button
        type="button"
        className="status-item status-item-clickable"
        onClick={() => {
          setReopen(false);
          setFilter("");
          setIsOpen(!isOpen);
        }}
        title="选择文件编码"
        aria-label={`选择文件编码，当前 ${current}`}
        aria-expanded={isOpen}
      >
        {current}
      </button>
      {isOpen && (
        <div className="encoding-picker-dropdown">
          {onReopen && (
            <div className="picker-options">
              <button
                type="button"
                aria-pressed={!reopen}
                className={!reopen ? "active" : ""}
                onClick={() => setReopen(false)}
              >
                通过编码保存
              </button>
              <button
                type="button"
                aria-pressed={reopen}
                className={reopen ? "active" : ""}
                onClick={() => setReopen(true)}
              >
                通过编码重新打开
              </button>
            </div>
          )}
          {onReopen && (
            <div className="encoding-hint" role="status">
              {reopen ? "仅改变当前读取方式，不修改磁盘文件" : "下次保存时将按所选编码重新写入文件"}
            </div>
          )}
          <input
            type="text"
            placeholder="搜索编码…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            autoFocus
            className="encoding-picker-search"
          />
          <div className="encoding-picker-list" role="listbox" aria-label="文件编码">
            {filtered.map((enc) => (
              <button
                key={enc.id}
                type="button"
                role="option"
                aria-selected={enc.id === currentEncoding}
                className={`encoding-picker-item ${enc.id === currentEncoding ? "active" : ""}`}
                onClick={() => {
                  if (reopen && onReopen) onReopen(enc.id);
                  else onSelect(enc.id);
                  setIsOpen(false);
                  setFilter("");
                }}
              >
                {enc.label}
                {enc.id === currentEncoding && <McIcons.Check size={14} />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default EncodingPicker;
