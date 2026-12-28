/**
 * CommandPalette - 命令面板与文件快速打开。
 *
 * 两种模式共用一个输入框和列表：
 * - files：按名称搜索工作区里的文件并打开（⌘P / Ctrl+P）
 * - commands：搜索并执行命令（⇧⌘P / Ctrl+Shift+P）
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import type { FileListEntry } from "@shared/types/ipc";
import { FileTypeIcon } from "./FileTypeIcon";
import { McIcons } from "./McIcons";
import { rankFiles } from "./commandPalette/rankFiles";
import { isImeKey } from "../utils/keyboard";
import { formatShortcut, getPlatform, type Platform } from "../utils/platform";
import "./CommandPalette.css";

export interface Command {
  id: string;
  label: string;
  category?: string;
  /** formatShortcut 的写法，例如 "Mod+S"；只写真的能触发的快捷键 */
  keybinding?: string;
  handler: () => void;
}

export type CommandPaletteMode = "files" | "commands";

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  commands: Command[];
  mode?: CommandPaletteMode;
  workspaceRoot?: string | null;
  onOpenFile?: (path: string, name: string) => void;
  /** 默认取当前平台；测试里显式传入 */
  platform?: Platform;
}

/** 文件模式一次最多显示的条数 */
const MAX_FILE_RESULTS = 50;

type FileState =
  | { status: "idle" | "loading" | "error" }
  | { status: "ready"; files: FileListEntry[] };

function filterCommands(commands: Command[], search: string): Command[] {
  if (!search) return commands;
  const lower = search.toLowerCase();
  return commands
    .filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(lower) ||
        cmd.category?.toLowerCase().includes(lower) ||
        cmd.id.toLowerCase().includes(lower),
    )
    .sort((a, b) => {
      const aStart = a.label.toLowerCase().startsWith(lower) ? 0 : 1;
      const bStart = b.label.toLowerCase().startsWith(lower) ? 0 : 1;
      return aStart - bStart;
    });
}

function parentDir(relativePath: string): string {
  const cut = relativePath.lastIndexOf("/");
  return cut > 0 ? relativePath.slice(0, cut) : "";
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  commands,
  mode = "commands",
  workspaceRoot = null,
  onOpenFile,
  platform = getPlatform(),
}) => {
  const [search, setSearch] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [fileState, setFileState] = useState<FileState>({ status: "idle" });
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const isFiles = mode === "files";

  // 每次打开时重置输入与选中项
  useEffect(() => {
    if (isOpen) {
      setSearch("");
      setSelectedIndex(0);
      inputRef.current?.focus();
    }
  }, [isOpen, mode]);

  // 文件模式：打开时读取一次工作区的文件列表
  useEffect(() => {
    if (!isOpen || !isFiles || !workspaceRoot) {
      setFileState({ status: "idle" });
      return;
    }
    let cancelled = false;
    setFileState({ status: "loading" });
    window.mindcode.fs
      .getAllFiles(workspaceRoot)
      .then((result) => {
        if (cancelled) return;
        setFileState(
          result?.success ? { status: "ready", files: result.data ?? [] } : { status: "error" },
        );
      })
      .catch(() => {
        if (!cancelled) setFileState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isFiles, workspaceRoot]);

  const filteredCommands = useMemo(
    () => (isFiles ? [] : filterCommands(commands, search)),
    [isFiles, commands, search],
  );
  const filteredFiles = useMemo(
    () =>
      isFiles && fileState.status === "ready"
        ? rankFiles(fileState.files, search, MAX_FILE_RESULTS)
        : [],
    [isFiles, fileState, search],
  );
  const count = isFiles ? filteredFiles.length : filteredCommands.length;

  // 确保选中项可见
  useEffect(() => {
    if (selectedIndex >= count) setSelectedIndex(Math.max(0, count - 1));
    const item = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    item?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex, count]);

  const executeCommand = useCallback(
    (cmd: Command): void => {
      onClose();
      setTimeout(() => cmd.handler(), 50);
    },
    [onClose],
  );

  const openFile = useCallback(
    (file: FileListEntry): void => {
      onClose();
      onOpenFile?.(file.path, file.name);
    },
    [onClose, onOpenFile],
  );

  const activate = (index: number): void => {
    if (isFiles) {
      if (filteredFiles[index]) openFile(filteredFiles[index]);
    } else if (filteredCommands[index]) {
      executeCommand(filteredCommands[index]);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (isImeKey(e)) return;
    switch (e.key) {
      case "Tab":
        // 列表项通过方向键选择，输入框是浮层唯一的 Tab 停靠点。
        e.preventDefault();
        break;
      case "ArrowDown":
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, count - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
        break;
      case "Enter":
        e.preventDefault();
        activate(selectedIndex);
        break;
      case "Escape":
        e.preventDefault();
        onClose();
        break;
    }
  };

  if (!isOpen) return null;

  let emptyText: string | null = null;
  if (isFiles) {
    if (!workspaceRoot) emptyText = "还没有打开文件夹";
    else if (fileState.status === "loading") emptyText = "正在读取文件列表…";
    else if (fileState.status === "error") emptyText = "读取文件列表失败";
    else if (count === 0) emptyText = "没有匹配的文件";
  } else if (count === 0) {
    emptyText = "没有匹配的命令";
  }

  return (
    <div className="command-palette-backdrop" data-testid="command-palette" onClick={onClose}>
      <div
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label={isFiles ? "搜索文件" : "命令面板"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="command-palette-input-row">
          <McIcons.Search size={15} />
          <input
            ref={inputRef}
            className="command-palette-input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-autocomplete="list"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={isFiles ? "按名称搜索文件" : "输入命令"}
            spellCheck={false}
          />
        </div>

        <div
          className="command-palette-list"
          id="command-palette-list"
          role="listbox"
          ref={listRef}
        >
          {emptyText ? (
            <div className="command-palette-empty">{emptyText}</div>
          ) : isFiles ? (
            filteredFiles.map((file, idx) => (
              <div
                key={file.path}
                className="command-palette-item"
                role="option"
                aria-selected={idx === selectedIndex}
                onClick={() => openFile(file)}
                onMouseEnter={() => setSelectedIndex(idx)}
              >
                <FileTypeIcon name={file.name} />
                <span className="command-palette-label">{file.name}</span>
                <span className="command-palette-detail">{parentDir(file.relativePath)}</span>
              </div>
            ))
          ) : (
            filteredCommands.map((cmd, idx) => (
              <div
                key={cmd.id}
                className="command-palette-item"
                role="option"
                aria-selected={idx === selectedIndex}
                onClick={() => executeCommand(cmd)}
                onMouseEnter={() => setSelectedIndex(idx)}
              >
                <span className="command-palette-label">{cmd.label}</span>
                {cmd.category && <span className="command-palette-detail">{cmd.category}</span>}
                {cmd.keybinding && (
                  <kbd className="mc-kbd">{formatShortcut(cmd.keybinding, platform)}</kbd>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
