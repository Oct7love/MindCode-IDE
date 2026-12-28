import React, { useRef, useCallback, useEffect } from "react";
import { FileTypeIcon } from "./FileTypeIcon";
import { McIcons } from "./McIcons";
import "./EditorTabs.css";

interface EditorFile {
  id: string;
  name: string;
  path: string;
  isDirty?: boolean;
  isPreview?: boolean;
  originalPath?: string;
  isSettings?: boolean;
}

interface EditorTabsProps {
  openFiles: EditorFile[];
  activeFileId: string | null;
  onSwitchFile: (id: string) => void;
  onCloseFile: (id: string) => void;
}

export const EditorTabs: React.FC<EditorTabsProps> = ({
  openFiles,
  activeFileId,
  onSwitchFile,
  onCloseFile,
}) => {
  const tabsScrollRef = useRef<HTMLDivElement>(null);

  // 标签多到放不下时，切换后把当前标签滚进可见范围
  useEffect(() => {
    tabsScrollRef.current
      ?.querySelector<HTMLElement>('.tab[aria-selected="true"]')
      ?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [activeFileId, openFiles.length]);

  const handleTabsWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (tabsScrollRef.current && e.deltaY !== 0) {
      e.preventDefault();
      tabsScrollRef.current.scrollLeft += e.deltaY;
    }
  }, []);

  // 没有打开文件时不占位，编辑区整块留给欢迎页
  if (openFiles.length === 0) return null;

  return (
    <div className="tabs-wrapper">
      <div className="tabs-scroll" ref={tabsScrollRef} onWheel={handleTabsWheel} role="tablist">
        {openFiles.map((file) => {
          const isActive = file.id === activeFileId;
          return (
            <div
              key={file.id}
              className={`tab${isActive ? " active" : ""}${file.isDirty ? " modified" : ""}${file.isPreview ? " preview" : ""}`}
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              data-testid={`editor-tab-${file.name}`}
              data-dirty={file.isDirty ? "true" : "false"}
              onClick={() => onSwitchFile(file.id)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " "))
                  onSwitchFile(file.id);
              }}
              title={file.isPreview ? `预览：${file.originalPath || file.path}` : file.path}
            >
              <span className="tab-icon">
                {file.isSettings ? (
                  <McIcons.Settings size={14} />
                ) : (
                  <FileTypeIcon name={file.name} plain={file.isPreview} />
                )}
              </span>
              <span className="tab-label">{file.name}</span>
              <span className="tab-trailing">
                {file.isDirty && (
                  <span className="tab-dirty" data-testid={`editor-tab-dirty-${file.name}`} />
                )}
                <button
                  type="button"
                  className="tab-close"
                  data-testid={`editor-tab-close-${file.name}`}
                  aria-label={`关闭 ${file.name}`}
                  title="关闭"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseFile(file.id);
                  }}
                >
                  <McIcons.Close size={12} />
                </button>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
