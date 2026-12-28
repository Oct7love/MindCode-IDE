import React, { useState, useEffect, useRef } from "react";
import type { EditorFile } from "../../stores";
import { useAIStore, useFileStore, SUPPORTED_LANGUAGES } from "../../stores";
import { useMarkerStore } from "../../stores/useMarkerStore";
import type { GitSummary } from "../../hooks/useGitStatus";
import { EncodingPicker } from "../EncodingPicker";
import { LSPStatus } from "../LSP";
import { McIcons } from "../McIcons";
import { saveSetting, useEditorSettings } from "../../stores/useEditorSettings";
import { useIndexStore } from "../../services/indexService";
import "./StatusBar.css";

interface StatusBarProps {
  activeFile: EditorFile | undefined;
  settingsActive?: boolean;
  zoomPercent: number;
  cursorPosition: { line: number; column: number };
  onLanguageChange: (fileId: string, language: string) => void;
  /** 当前工作区的 Git 摘要，由 App 统一获取 */
  git: GitSummary;
}

const PLAIN_TEXT = "纯文本";

// 索引状态指示器
const IndexStatusIndicator: React.FC = () => {
  const { status, indexedFiles, totalFiles, error } = useIndexStore();
  if (status === "idle") return null;

  const labels: Record<string, string> = {
    scanning: "扫描文件…",
    indexing: `索引中 ${indexedFiles}/${totalFiles}`,
    complete: `已索引 ${indexedFiles} 个文件`,
    error: "索引失败",
  };
  const label = labels[status] ?? "";
  const percent = totalFiles > 0 ? Math.round((indexedFiles / totalFiles) * 100) : 0;

  return (
    <span
      className={`status-item status-index status-index--${status}`}
      title={error || `代码索引：${label}`}
    >
      {status === "error" ? <McIcons.Warning size={12} /> : <span className="status-dot" />}
      <span>{label}</span>
      {status === "indexing" && totalFiles > 0 && (
        <span className="status-progress">
          <span className="status-progress-fill" style={{ width: `${percent}%` }} />
        </span>
      )}
    </span>
  );
};

export const StatusBar: React.FC<StatusBarProps> = ({
  activeFile,
  settingsActive,
  zoomPercent,
  cursorPosition,
  onLanguageChange,
  git,
}) => {
  const { setFileEncoding, reopenWithEncoding } = useFileStore();
  const errors = useMarkerStore((state) => state.errors);
  const warnings = useMarkerStore((state) => state.warnings);
  const aiBusy = useAIStore((state) => state.isLoading);
  const [showIndentPicker, setShowIndentPicker] = useState(false);
  const [showLangPicker, setShowLangPicker] = useState(false);
  const indent = {
    type: useEditorSettings((s) => s["editor.insertSpaces"]) ? "spaces" : "tabs",
    size: useEditorSettings((s) => s["editor.tabSize"]),
  };
  const [langFilter, setLangFilter] = useState("");
  const indentRef = useRef<HTMLDivElement>(null);
  const langRef = useRef<HTMLDivElement>(null);

  // 点击外部关闭选择器
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (indentRef.current && !indentRef.current.contains(e.target as Node))
        setShowIndentPicker(false);
      if (langRef.current && !langRef.current.contains(e.target as Node)) setShowLangPicker(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // 获取语言显示名称
  const getLanguageDisplayName = (fileName: string): string => {
    const ext = "." + fileName.split(".").pop()?.toLowerCase();
    const lang = SUPPORTED_LANGUAGES.find((l) => l.ext === ext);
    return lang?.name || PLAIN_TEXT;
  };

  const currentLang = activeFile ? getLanguageDisplayName(activeFile.name) : PLAIN_TEXT;
  const currentLangId =
    activeFile?.language ||
    SUPPORTED_LANGUAGES.find((l) => l.ext === "." + activeFile?.name.split(".").pop())?.id ||
    "plaintext";

  const indentLabel = `${indent.type === "spaces" ? "空格" : "制表符"}：${indent.size}`;

  const filteredLangs = SUPPORTED_LANGUAGES.filter(
    (l) =>
      l.name.toLowerCase().includes(langFilter.toLowerCase()) ||
      l.id.includes(langFilter.toLowerCase()),
  );

  return (
    <footer className="statusbar" data-testid="status-bar">
      {/* 左侧：Git、诊断、索引 */}
      <div className="statusbar-left">
        {git.isRepo ? (
          <>
            <span className="status-item status-branch" title={`当前分支：${git.branch}`}>
              <McIcons.GitBranch size={12} />
              <span>{git.branch || "HEAD"}</span>
            </span>
            {git.changed > 0 && (
              <span
                className="status-item"
                title={`未暂存 ${git.unstaged} 个，已暂存 ${git.staged} 个`}
              >
                {git.changed} 处改动
              </span>
            )}
          </>
        ) : (
          <span className="status-item">无 Git 仓库</span>
        )}

        {errors + warnings > 0 && (
          <span className="status-item" title={`${errors} 个错误，${warnings} 个警告`}>
            <span className="status-count status-count--error" data-testid="status-errors">
              <McIcons.ErrorCircle size={12} />
              {errors}
            </span>
            <span className="status-count status-count--warning" data-testid="status-warnings">
              <McIcons.Warning size={12} />
              {warnings}
            </span>
          </span>
        )}

        <IndexStatusIndicator />
      </div>

      {/* 右侧：文件信息 */}
      <div className="statusbar-right">
        {!settingsActive && (
          <>
            <span className="status-item" title="光标位置">
              行 {cursorPosition.line}，列 {cursorPosition.column}
            </span>

            {/* 缩进设置 */}
            <div
              ref={indentRef}
              className="status-item-wrapper"
              onKeyDown={(e) => e.key === "Escape" && setShowIndentPicker(false)}
            >
              <button
                type="button"
                className="status-item status-item-clickable"
                onClick={() => setShowIndentPicker(!showIndentPicker)}
                title="更改缩进设置"
                aria-label={`更改缩进设置，当前${indentLabel}`}
                aria-expanded={showIndentPicker}
              >
                {indentLabel}
              </button>
              {showIndentPicker && (
                <div className="statusbar-picker indent-picker">
                  <div className="picker-section">
                    <div className="picker-label">缩进类型</div>
                    <div className="picker-options">
                      <button
                        className={indent.type === "spaces" ? "active" : ""}
                        onClick={() => saveSetting("editor.insertSpaces", true)}
                      >
                        空格
                      </button>
                      <button
                        className={indent.type === "tabs" ? "active" : ""}
                        onClick={() => saveSetting("editor.insertSpaces", false)}
                      >
                        制表符
                      </button>
                    </div>
                  </div>
                  <div className="picker-section">
                    <div className="picker-label">缩进大小</div>
                    <div className="picker-options">
                      {[2, 4, 8].map((size) => (
                        <button
                          key={size}
                          className={indent.size === size ? "active" : ""}
                          onClick={() => saveSetting("editor.tabSize", size)}
                        >
                          {size}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 编码选择器 */}
            <EncodingPicker
              key={activeFile?.id}
              onReopen={
                activeFile && !activeFile.isPreview && !activeFile.isUntitled
                  ? (enc) => reopenWithEncoding(activeFile.id, enc)
                  : undefined
              }
              currentEncoding={activeFile?.encoding || "utf8"}
              onSelect={(enc) => activeFile && setFileEncoding(activeFile.id, enc)}
            />

            {/* 语言选择器 */}
            <div
              ref={langRef}
              className="status-item-wrapper"
              onKeyDown={(e) => e.key === "Escape" && setShowLangPicker(false)}
            >
              <button
                type="button"
                className="status-item status-item-clickable"
                onClick={() => {
                  setShowLangPicker(!showLangPicker);
                  setLangFilter("");
                }}
                title="更改语言模式"
                aria-label={`更改语言模式，当前 ${currentLang}`}
                aria-expanded={showLangPicker}
              >
                {currentLang}
              </button>
              {showLangPicker && (
                <div className="statusbar-picker lang-picker">
                  <input
                    type="text"
                    placeholder="搜索语言…"
                    value={langFilter}
                    onChange={(e) => setLangFilter(e.target.value)}
                    autoFocus
                    className="picker-search"
                  />
                  <div className="picker-list" role="listbox" aria-label="语言模式">
                    {filteredLangs.map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        role="option"
                        aria-selected={lang.id === currentLangId}
                        className={`picker-item ${lang.id === currentLangId ? "active" : ""}`}
                        onClick={() => {
                          if (activeFile) onLanguageChange(activeFile.id, lang.id);
                          setShowLangPicker(false);
                        }}
                      >
                        <span className="lang-name">{lang.name}</span>
                        <span className="lang-ext">{lang.ext}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* LSP 状态 */}
            {activeFile && <LSPStatus currentLanguage={activeFile.language} />}
          </>
        )}
        {aiBusy && (
          <span className="status-item status-ai" title="AI 正在生成回复">
            <span className="status-dot status-dot--accent" />
            AI 生成中
          </span>
        )}

        {zoomPercent !== 100 && (
          <span className="status-item" title="界面缩放">
            {zoomPercent}%
          </span>
        )}
      </div>
    </footer>
  );
};

export default StatusBar;
