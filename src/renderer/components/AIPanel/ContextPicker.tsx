import React, { useState, useEffect, useRef, useCallback } from "react";
import { McIcons } from "../McIcons";
import { contextIcon } from "./aiIcons";
import type {
  FileEntry,
  FileListEntry,
  GitCommitLog,
  IndexSymbol,
  RelatedCodeEntry,
  SearchMatch,
} from "../../../shared/types/ipc";
import { useAIStore, useFileStore } from "../../stores";
import type { ContextItem } from "../../stores/useAIStore";
import { isImeKey } from "../../utils/keyboard";
import "./ContextPicker.css";

type PickerMode =
  | "file"
  | "selection"
  | "folder"
  | "symbol"
  | "codebase"
  | "web"
  | "docs"
  | "git"
  | "menu";

/** 结果列表项的类型：PickerMode 去掉纯菜单态与选区态，余下的都是 ContextType 的成员 */
type PickerResultType = Exclude<PickerMode, "menu" | "selection">;

/** 结果项携带的数据：ContextItem 的 data，加上各来源的附加字段 */
type PickerResultData = ContextItem["data"] & {
  relevance?: number;
  line?: number;
  query?: string;
  hash?: string;
  message?: string;
  author?: string;
  date?: string;
};

interface PickerResult {
  id: string;
  label: string;
  type: PickerResultType;
  data: PickerResultData;
}

interface ContextPickerProps {
  isOpen: boolean;
  onClose: () => void;
  /** 固定定位：给 y 就按上沿放；给 bottom（到视口下沿的距离）就按下沿放，列表矮的时候也贴着锚点 */
  position?: { x: number; y?: number; bottom?: number };
  inputRef?: React.RefObject<HTMLTextAreaElement>;
  /** T23: 从输入框 @ 后传入的即时查询文本 */
  initialQuery?: string;
}

/** 一种上下文类型的线性图标 */
const MenuIcon: React.FC<{ type: string }> = ({ type }) => {
  const Icon = contextIcon(type);
  return <Icon size={13} className="context-picker-icon" />;
};

export const ContextPicker: React.FC<ContextPickerProps> = ({
  isOpen,
  onClose,
  position,
  inputRef: _inputRef,
  initialQuery,
}) => {
  const { addContext } = useAIStore();
  const { fileTree, workspaceRoot, getActiveFile } = useFileStore();
  const [mode, setMode] = useState<PickerMode>("menu");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<PickerResult[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const menuItems = [
    { type: "file" as const, label: "文件" },
    { type: "selection" as const, label: "当前选区" },
    { type: "folder" as const, label: "目录" },
    { type: "symbol" as const, label: "符号" },
    { type: "codebase" as const, label: "语义搜索" },
    { type: "web" as const, label: "网络搜索" },
    { type: "docs" as const, label: "文档" },
    { type: "git" as const, label: "Git 历史" },
  ];

  useEffect(() => {
    // 聚焦搜索框
    if (isOpen && searchRef.current) setTimeout(() => searchRef.current?.focus(), 50);
    if (!isOpen) {
      setMode("menu");
      setSearch("");
      setResults([]);
    }
  }, [isOpen]);

  // T23: 响应 initialQuery 变化，自动进入搜索模式
  useEffect(() => {
    if (!isOpen || !initialQuery) return;
    // 支持类型前缀: @file:xxx, @symbol:xxx 等
    const prefixMatch = initialQuery.match(/^(file|symbol|folder|codebase|web|docs|git):(.*)$/);
    if (prefixMatch) {
      const targetMode = prefixMatch[1] as PickerMode;
      const query = prefixMatch[2];
      if (mode !== targetMode) setMode(targetMode);
      if (search !== query) setSearch(query);
    } else {
      // 默认进入 file 搜索模式
      if (mode === "menu") setMode("file");
      if (search !== initialQuery) setSearch(initialQuery);
    }
  }, [isOpen, initialQuery]);

  useEffect(() => {
    // 点击外部关闭
    const handleClickOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) onClose();
    };
    if (isOpen) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen, onClose]);

  const searchFiles = useCallback(
    async (query: string) => {
      // 搜索文件
      if (!workspaceRoot || !query) return setResults([]);
      try {
        const response = await window.mindcode?.fs?.getAllFiles?.(workspaceRoot);
        const allFiles = response?.data || [];
        const matches = allFiles
          .filter((f: FileListEntry | string) => {
            const filePath = typeof f === "string" ? f : f.path;
            return filePath.toLowerCase().includes(query.toLowerCase());
          })
          .slice(0, 10);
        setResults(
          matches.map((f: FileListEntry | string) => {
            const filePath = typeof f === "string" ? f : f.path;
            const fileName = filePath.split(/[/\\]/).pop() || filePath;
            return {
              id: filePath,
              label: fileName,
              type: "file" as const,
              data: { path: filePath },
            };
          }),
        );
      } catch {
        setResults([]);
      }
    },
    [workspaceRoot],
  );

  const searchFolders = useCallback(
    async (query: string) => {
      // 搜索目录
      if (!workspaceRoot) return setResults([]);
      const flattenFolders = (nodes: typeof fileTree, path = ""): string[] =>
        nodes.flatMap((n) =>
          n.type === "folder"
            ? [path + n.name, ...flattenFolders(n.children || [], path + n.name + "/")]
            : [],
        );
      const folders = flattenFolders(fileTree);
      const matches = folders
        .filter((f) => f.toLowerCase().includes(query.toLowerCase()))
        .slice(0, 10);
      setResults(
        matches.map((f) => ({
          id: f,
          label: f,
          type: "folder" as const,
          data: { path: workspaceRoot + "/" + f },
        })),
      );
    },
    [workspaceRoot, fileTree],
  );

  const searchSymbols = useCallback(
    async (query: string) => {
      // 搜索符号
      if (!workspaceRoot || !query) return setResults([]);
      try {
        const res = await window.mindcode?.index?.searchSymbols?.(query, 10);
        if (res?.success && res.data) {
          setResults(
            res.data.map((s: IndexSymbol) => ({
              id: s.id || s.name,
              label: `${s.kind || ""} ${s.name} (${s.filePath?.split(/[/\\]/).pop()}:${s.startLine})`,
              type: "symbol" as const,
              data: {
                path: s.filePath,
                content: s.signature || s.name,
                range: { start: s.startLine, end: s.endLine },
              },
            })),
          );
        }
      } catch {
        setResults([]);
      }
    },
    [workspaceRoot],
  );

  const searchCodebase = useCallback(
    async (query: string) => {
      // @codebase 语义搜索
      if (!workspaceRoot || !query) return setResults([]);
      setLoading(true);
      try {
        const res = await window.mindcode?.index?.getRelatedCode?.(query, 10);
        if (res?.success && res.data) {
          setResults(
            res.data.map((r: RelatedCodeEntry, i: number) => ({
              id: `code-${i}`,
              label: `${r.filePath?.split(/[/\\]/).pop()} (相关度: ${Math.round(r.relevance * 100)}%)`,
              type: "codebase" as const,
              data: { path: r.filePath, content: r.code, relevance: r.relevance },
            })),
          );
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [workspaceRoot],
  );

  const searchWeb = useCallback(async (query: string) => {
    // @web 网络搜索（模拟）
    if (!query) return setResults([]);
    setLoading(true);
    // 实际实现需要调用搜索 API，这里添加占位
    const webResults = [
      {
        id: "web-1",
        label: `搜索: "${query}" (需要配置搜索API)`,
        type: "web" as const,
        data: { query, content: `网络搜索: ${query}` },
      },
    ];
    setResults(webResults);
    setLoading(false);
  }, []);

  const searchDocs = useCallback(
    async (query: string) => {
      // @docs 文档搜索
      if (!workspaceRoot || !query) return setResults([]);
      setLoading(true);
      try {
        // 搜索 .md 文件
        const res = await window.mindcode?.fs?.searchInFiles?.({
          workspacePath: workspaceRoot,
          query,
          maxResults: 10,
        });
        if (res?.success && res.data) {
          const mdFiles = res.data.filter((r: SearchMatch) => r.file.endsWith(".md"));
          setResults(
            mdFiles.map((r: SearchMatch) => ({
              id: r.file + ":" + r.line,
              label: `${r.relativePath}:${r.line}`,
              type: "docs" as const,
              data: { path: r.file, content: r.text, line: r.line },
            })),
          );
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [workspaceRoot],
  );

  const searchGit = useCallback(
    async (query: string) => {
      // @git Git历史
      if (!workspaceRoot) return setResults([]);
      setLoading(true);
      try {
        const res = await window.mindcode?.git?.log?.(workspaceRoot, 20);
        if (res?.success && res.data) {
          const filtered = query
            ? res.data.filter(
                (c: GitCommitLog) =>
                  c.message.toLowerCase().includes(query.toLowerCase()) ||
                  c.author.toLowerCase().includes(query.toLowerCase()),
              )
            : res.data;
          setResults(
            filtered.slice(0, 10).map((c: GitCommitLog) => ({
              id: c.hash,
              label: `${c.shortHash} - ${c.message.slice(0, 50)}`,
              type: "git" as const,
              data: {
                hash: c.hash,
                message: c.message,
                author: c.author,
                date: c.date,
                content: `提交: ${c.shortHash}\n作者: ${c.author}\n日期: ${c.date}\n\n${c.message}`,
              },
            })),
          );
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [workspaceRoot],
  );

  useEffect(() => {
    // 搜索防抖
    const timer = setTimeout(
      () => {
        if (mode === "file") searchFiles(search);
        else if (mode === "folder") searchFolders(search);
        else if (mode === "symbol") searchSymbols(search);
        else if (mode === "codebase") searchCodebase(search);
        else if (mode === "web") searchWeb(search);
        else if (mode === "docs") searchDocs(search);
        else if (mode === "git") searchGit(search);
      },
      mode === "codebase" || mode === "web" ? 500 : 200,
    ); // 语义搜索需要更长延迟
    return () => clearTimeout(timer);
  }, [
    search,
    mode,
    searchFiles,
    searchFolders,
    searchSymbols,
    searchCodebase,
    searchWeb,
    searchDocs,
    searchGit,
  ]);

  const handleSelect = async (item: (typeof results)[0] | (typeof menuItems)[0]) => {
    // 选择项目
    if ("type" in item && item.type !== "selection") {
      if (mode === "menu") return setMode(item.type);
    }
    if (item.type === "selection") {
      // 添加当前选区
      const activeFile = getActiveFile();
      if (activeFile && window.getSelection) {
        const selectionObj = window.getSelection();
        const selectionText = selectionObj?.toString() || "";
        if (selectionText) {
          addContext({
            id: `sel-${Date.now()}`,
            type: "selection",
            label: `选区 (${activeFile.name})`,
            data: { path: activeFile.path, content: selectionText },
          });
          onClose();
        }
      }
      return;
    }
    if ("data" in item) {
      // 添加上下文
      let content = item.data?.content || "";
      if (item.type === "file" && item.data.path && !content) {
        try {
          const res = await window.mindcode?.fs?.readFile?.(item.data.path);
          content = res?.success && res.data ? res.data : "";
        } catch {}
      } else if (item.type === "folder" && item.data.path && !content) {
        try {
          const res = await window.mindcode?.fs?.readDir?.(item.data.path);
          content =
            res?.success && res.data
              ? res.data
                  .map((f: FileEntry) => (f.type === "folder" ? `${f.name}/` : f.name))
                  .join("\n")
              : "";
        } catch {}
      }
      addContext({
        id: `ctx-${Date.now()}`,
        type: item.type,
        label: item.label,
        data: { ...item.data, content },
      });
      onClose();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (isImeKey(e)) return;
    // 键盘导航
    const items = mode === "menu" ? menuItems : results;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (items[selectedIndex]) handleSelect(items[selectedIndex]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (mode === "menu") onClose();
      else setMode("menu");
    } else if (e.key === "Backspace" && !search && mode !== "menu") setMode("menu");
  };

  if (!isOpen) return null;

  const style: React.CSSProperties = position
    ? position.bottom !== undefined
      ? { position: "fixed", left: position.x, bottom: position.bottom }
      : { position: "fixed", left: position.x, top: position.y }
    : {};

  return (
    <div ref={pickerRef} className="context-picker" style={style}>
      <div className="context-picker-header">
        {mode !== "menu" && (
          <button
            type="button"
            className="context-picker-back"
            title="返回"
            aria-label="返回"
            onClick={() => setMode("menu")}
          >
            <McIcons.ChevronRight size={12} className="context-picker-back-icon" />
          </button>
        )}
        <input
          ref={searchRef}
          className="context-picker-search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            mode === "menu"
              ? "引用什么？"
              : `搜索${menuItems.find((item) => item.type === mode)?.label ?? ""}`
          }
        />
      </div>
      <div className="context-picker-list">
        {mode === "menu" ? (
          menuItems.map((item, i) => (
            <div
              key={item.type}
              className={`context-picker-item ${i === selectedIndex ? "selected" : ""}`}
              onClick={() => handleSelect(item)}
              onMouseEnter={() => setSelectedIndex(i)}
            >
              <MenuIcon type={item.type} />
              <span className="context-picker-label">{item.label}</span>
              <span className="context-picker-keyword">@{item.type}</span>
            </div>
          ))
        ) : loading ? (
          <div className="context-picker-loading">
            <span className="context-picker-spinner" />
            搜索中…
          </div>
        ) : results.length > 0 ? (
          results.map((item, i) => {
            return (
              <div
                key={item.id}
                className={`context-picker-item ${i === selectedIndex ? "selected" : ""}`}
                onClick={() => handleSelect(item)}
                onMouseEnter={() => setSelectedIndex(i)}
              >
                <MenuIcon type={item.type} />
                <span className="context-picker-label">{item.label}</span>
              </div>
            );
          })
        ) : search ? (
          <div className="context-picker-empty">未找到匹配项</div>
        ) : (
          <div className="context-picker-empty">
            {mode === "codebase"
              ? "输入查询语义搜索代码"
              : mode === "web"
                ? "输入关键词搜索网络"
                : mode === "docs"
                  ? "搜索项目文档"
                  : mode === "git"
                    ? "搜索提交历史"
                    : "输入关键词搜索"}
          </div>
        )}
      </div>
    </div>
  );
};

export default ContextPicker;
