/**
 * MindCode - 集成终端组件
 * 简易实现，支持基本的命令执行
 */

import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from "react";
import { getRawErrorMessage } from "../../shared/utils/errors";
import { isImeKey } from "../utils/keyboard";
import "./Terminal.css";

interface TerminalLine {
  id: string;
  type: "input" | "output" | "error" | "system";
  content: string;
  timestamp: Date;
}

interface TerminalProps {
  workspacePath: string | null;
  isVisible: boolean;
}

/** 供底部面板的“清空”按钮调用 */
export interface TerminalHandle {
  clear: () => void;
}

export const Terminal = forwardRef<TerminalHandle, TerminalProps>(function Terminal(
  { workspacePath, isVisible },
  ref,
) {
  const [lines, setLines] = useState<TerminalLine[]>([]);
  useImperativeHandle(
    ref,
    () => ({
      clear: () => {
        setLines([]);
        inputRef.current?.focus(); // 清空后可以直接继续输入
      },
    }),
    [],
  );
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [isExecuting, setIsExecuting] = useState(false);
  const [currentDir, setCurrentDir] = useState(workspacePath || "");

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 更新工作目录
  useEffect(() => {
    if (workspacePath && currentDir !== workspacePath) {
      setCurrentDir(workspacePath);
      addLine("system", `工作目录: ${workspacePath}`);
    }
  }, [workspacePath]);

  // 自动滚动到底部
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines]);

  // 聚焦输入框
  useEffect(() => {
    if (isVisible) {
      inputRef.current?.focus();
    }
  }, [isVisible]);

  const addLine = useCallback((type: TerminalLine["type"], content: string) => {
    setLines((prev) => [
      ...prev,
      {
        id: Date.now().toString() + Math.random(),
        type,
        content,
        timestamp: new Date(),
      },
    ]);
  }, []);

  // 执行命令
  const executeCommand = useCallback(
    async (cmd: string) => {
      if (!cmd.trim()) return;

      // 添加输入行
      addLine("input", `$ ${cmd}`);
      setHistory((prev) => [...prev, cmd]);
      setHistoryIndex(-1);
      setIsExecuting(true);

      // 内置命令处理
      const trimmedCmd = cmd.trim();

      // clear / cls 命令
      if (trimmedCmd === "clear" || trimmedCmd === "cls") {
        setLines([]);
        setIsExecuting(false);
        return;
      }

      // cd 命令
      if (trimmedCmd.startsWith("cd ")) {
        const newDir = trimmedCmd.slice(3).trim();
        if (window.mindcode?.terminal) {
          try {
            const result = await window.mindcode.terminal.cd(currentDir, newDir);
            if (result.success && result.data) {
              setCurrentDir(result.data);
              addLine("output", result.data);
            } else {
              addLine("error", result.error || "目录不存在");
            }
          } catch (err: unknown) {
            addLine("error", getRawErrorMessage(err));
          }
        } else {
          addLine("error", "终端 API 不可用");
        }
        setIsExecuting(false);
        return;
      }

      // pwd 命令
      if (trimmedCmd === "pwd") {
        addLine("output", currentDir || process.cwd?.() || "未知");
        setIsExecuting(false);
        return;
      }

      // 执行外部命令
      if (window.mindcode?.terminal) {
        try {
          const result = await window.mindcode.terminal.execute(trimmedCmd, currentDir);
          if (result.success) {
            if (result.data?.stdout) {
              result.data.stdout.split("\n").forEach((line: string) => {
                if (line.trim()) addLine("output", line);
              });
            }
            if (result.data?.stderr) {
              result.data.stderr.split("\n").forEach((line: string) => {
                if (line.trim()) addLine("error", line);
              });
            }
          } else {
            addLine("error", result.error || "命令执行失败");
          }
        } catch (err: unknown) {
          addLine("error", getRawErrorMessage(err));
        }
      } else {
        addLine("error", "终端 API 不可用，请在 Electron 中运行");
      }

      setIsExecuting(false);
    },
    [currentDir, addLine],
  );

  // 键盘事件处理
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (isImeKey(e)) return;
      if (e.key === "Enter") {
        e.preventDefault();
        executeCommand(input);
        setInput("");
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (history.length > 0) {
          const newIndex = historyIndex < history.length - 1 ? historyIndex + 1 : historyIndex;
          setHistoryIndex(newIndex);
          setInput(history[history.length - 1 - newIndex] || "");
        }
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (historyIndex > 0) {
          const newIndex = historyIndex - 1;
          setHistoryIndex(newIndex);
          setInput(history[history.length - 1 - newIndex] || "");
        } else {
          setHistoryIndex(-1);
          setInput("");
        }
      } else if (e.key === "c" && e.ctrlKey) {
        // Ctrl+C 取消
        if (isExecuting) {
          addLine("system", "^C");
          setIsExecuting(false);
        }
      } else if (e.key === "l" && e.ctrlKey) {
        // Ctrl+L 清屏
        e.preventDefault();
        setLines([]);
      }
    },
    [input, history, historyIndex, isExecuting, executeCommand, addLine],
  );

  // 获取当前目录显示名
  const displayDir = currentDir ? currentDir.split(/[/\\]/).pop() || currentDir : "~";

  if (!isVisible) return null;

  return (
    <div className="terminal-panel">
      <div className="terminal-content" ref={scrollRef} onClick={() => inputRef.current?.focus()}>
        {lines.map((line) => (
          <div key={line.id} className={`terminal-line terminal-line-${line.type}`}>
            {line.content}
          </div>
        ))}

        <div className="terminal-input-line">
          <span className="terminal-prompt">
            <span className="terminal-prompt-user">mindcode</span>
            <span className="terminal-prompt-sep">:</span>
            <span className="terminal-prompt-dir">{displayDir}</span>
            <span className="terminal-prompt-symbol">$</span>
          </span>
          <input
            ref={inputRef}
            type="text"
            className="terminal-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isExecuting}
            spellCheck={false}
            autoComplete="off"
          />
          {isExecuting && <span className="terminal-spinner" />}
        </div>
      </div>
    </div>
  );
});

export default Terminal;
