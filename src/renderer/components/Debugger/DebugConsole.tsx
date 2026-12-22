/**
 * 调试控制台
 * 用于求值表达式
 */

import React, { useState, useRef, useEffect } from "react";
import type { DebugSessionInfo } from "@shared/types/ipc";
import { getRawErrorMessage } from "@shared/utils/errors";
import { McIcons } from "../McIcons";

interface DebugConsoleProps {
  session: DebugSessionInfo | null;
  onEvaluate: (expression: string) => Promise<string>;
}

interface ConsoleEntry {
  id: string;
  type: "input" | "output" | "error";
  content: string;
  timestamp: number;
}

export const DebugConsole: React.FC<DebugConsoleProps> = ({ session, onEvaluate }) => {
  const [entries, setEntries] = useState<ConsoleEntry[]>([]);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 自动滚动到底部
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [entries]);

  const handleEvaluate = async () => {
    if (!input.trim() || !session) return;

    const expr = input.trim();
    const entryId = Date.now().toString();

    // 添加输入
    setEntries((prev) => [
      ...prev,
      {
        id: entryId + "-input",
        type: "input",
        content: expr,
        timestamp: Date.now(),
      },
    ]);

    // 添加到历史
    setHistory((prev) => [...prev, expr]);
    setHistoryIndex(-1);
    setInput("");

    try {
      const result = await onEvaluate(expr);
      setEntries((prev) => [
        ...prev,
        {
          id: entryId + "-output",
          type: "output",
          content: result,
          timestamp: Date.now(),
        },
      ]);
    } catch (error: unknown) {
      setEntries((prev) => [
        ...prev,
        {
          id: entryId + "-error",
          type: "error",
          content: getRawErrorMessage(error) || "求值失败",
          timestamp: Date.now(),
        },
      ]);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // 输入法正在选字：这次回车是确认候选词，不是求值
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") {
      handleEvaluate();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (history.length > 0) {
        const newIndex = historyIndex < history.length - 1 ? historyIndex + 1 : historyIndex;
        setHistoryIndex(newIndex);
        setInput(history[history.length - 1 - newIndex]);
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIndex > 0) {
        const newIndex = historyIndex - 1;
        setHistoryIndex(newIndex);
        setInput(history[history.length - 1 - newIndex]);
      } else if (historyIndex === 0) {
        setHistoryIndex(-1);
        setInput("");
      }
    }
  };

  const clearConsole = () => {
    setEntries([]);
  };

  return (
    <div className="debug-console">
      <div className="debug-console-entries" ref={listRef}>
        {entries.map((entry) => (
          <div key={entry.id} className={`debug-console-entry is-${entry.type}`}>
            {entry.type === "input" && <span className="debug-console-prompt">&gt;</span>}
            <span className="debug-console-text">{entry.content}</span>
          </div>
        ))}
      </div>

      <div className="debug-console-input-row">
        <span className="debug-console-prompt">&gt;</span>
        <input
          ref={inputRef}
          type="text"
          className="debug-console-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={session ? "输入表达式求值" : "开始调试后可用"}
          aria-label="表达式"
          disabled={!session}
        />
        <button
          type="button"
          className="mc-icon-button"
          onClick={clearConsole}
          disabled={entries.length === 0}
          title="清空控制台"
          aria-label="清空控制台"
        >
          <McIcons.Trash size={14} />
        </button>
      </div>
    </div>
  );
};
