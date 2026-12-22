/**
 * 调试面板 - 主组件
 * 工具行、会话列表、四个页签（变量、调用栈、断点、控制台）
 */

import React, { useState, useEffect } from "react";
import { DebugToolbar } from "./DebugToolbar";
import { VariablesView } from "./VariablesView";
import { CallStackView } from "./CallStackView";
import { BreakpointsView } from "./BreakpointsView";
import { DebugConsole } from "./DebugConsole";
import type { Breakpoint, Variable, StackFrame } from "../../../core/debugger";
import type { DebugBreakpoint, DebugSessionInfo } from "@shared/types/ipc";
import { getRawErrorMessage } from "@shared/utils/errors";
import { McIcons } from "../McIcons";
import "./DebugPanel.css";

type PanelId = "variables" | "callstack" | "breakpoints" | "console";

const TABS: Array<{ id: PanelId; label: string }> = [
  { id: "variables", label: "变量" },
  { id: "callstack", label: "调用栈" },
  { id: "breakpoints", label: "断点" },
  { id: "console", label: "控制台" },
];

const STATE_LABELS: Record<DebugSessionInfo["state"], string> = {
  initializing: "正在启动",
  running: "运行中",
  paused: "已暂停",
  stopped: "已停止",
};

/**
 * debug:getBreakpoints 返回 DAP 断点，映射为断点视图使用的核心 Breakpoint 形状。
 * 注意：`enabled: true` 与 `id` 的 `file:line` 合成值都是占位——DAP 断点没有 enabled 语义，
 * 且未验证的断点没有 id。等 P1-11 把真实的 DAP 断点 id / 启用状态接上来后再替换。
 */
function toBreakpoint(bp: DebugBreakpoint): Breakpoint {
  const file = bp.source?.path ?? "";
  const line = bp.line ?? 0;
  return {
    id: bp.id !== undefined ? String(bp.id) : `${file}:${line}`,
    file,
    line,
    column: bp.column,
    enabled: true,
    verified: bp.verified,
  };
}

// debug:listSessions 的会话（DebugSessionInfo）不携带变量与调用栈；原代码读取
// active.variables / active.stackFrames 恒为 undefined，两个视图从未有过数据。
// 对应通道 debug:getVariables / debug:stackTrace 尚未接入面板，先如实保持为空。
const EMPTY_VARIABLES: Variable[] = [];
const EMPTY_STACK_FRAMES: StackFrame[] = [];

export const DebugPanel: React.FC = () => {
  const [activeSession, setActiveSession] = useState<DebugSessionInfo | null>(null);
  const [sessions, setSessions] = useState<DebugSessionInfo[]>([]);
  const [breakpoints, setBreakpoints] = useState<Breakpoint[]>([]);
  const [selectedPanel, setSelectedPanel] = useState<PanelId>("variables");
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // 加载调试会话
  useEffect(() => {
    loadSessions();
    const interval = setInterval(loadSessions, 1000);
    return () => clearInterval(interval);
  }, []);

  const loadSessions = async () => {
    const result = await window.mindcode.debug.listSessions();
    if (result.success && result.sessions) {
      const sessionList = result.sessions;
      setSessions(sessionList);
      if (sessionList.length > 0) {
        const active = sessionList.find((s) => s.state === "running" || s.state === "paused");
        if (active) setActiveSession(active);
      }
    }
  };

  // 加载断点
  useEffect(() => {
    loadBreakpoints();
  }, []);

  const loadBreakpoints = async () => {
    const result = await window.mindcode.debug.getBreakpoints();
    if (result.success && result.breakpoints) {
      setBreakpoints(result.breakpoints.map(toBreakpoint));
    }
  };

  // 调试控制
  const handleContinue = async () => {
    await window.mindcode.debug.continue(activeSession?.id);
    loadSessions();
  };

  const handlePause = async () => {
    await window.mindcode.debug.pause(activeSession?.id);
    loadSessions();
  };

  const handleStepOver = async () => {
    await window.mindcode.debug.stepOver(activeSession?.id);
    loadSessions();
  };

  const handleStepInto = async () => {
    await window.mindcode.debug.stepInto(activeSession?.id);
    loadSessions();
  };

  const handleStepOut = async () => {
    await window.mindcode.debug.stepOut(activeSession?.id);
    loadSessions();
  };

  const handleStop = async () => {
    await window.mindcode.debug.stop(activeSession?.id);
    setActiveSession(null);
    loadSessions();
  };

  const handleRestart = async () => {
    await window.mindcode.debug.restart(activeSession?.id);
    loadSessions();
  };

  // 启动调试
  const handleStart = async () => {
    // TODO: 显示配置选择对话框
    const config = {
      name: "Debug Node.js",
      type: "node" as const,
      request: "launch" as const,
      program: "${workspaceFolder}/index.js",
      cwd: "${workspaceFolder}",
    };

    setStarting(true);
    setStartError(null);
    try {
      const result = await window.mindcode.debug.start(config);
      if (result.success) {
        loadSessions();
      } else {
        setStartError(result.error || "未知原因");
      }
    } catch (error: unknown) {
      setStartError(getRawErrorMessage(error) || "未知原因");
    } finally {
      setStarting(false);
    }
  };

  // 没有手动刷新：会话每秒读取一次，断点在每次切到“断点”页签时重新读取
  const selectPanel = (id: PanelId): void => {
    setSelectedPanel(id);
    if (id === "breakpoints") void loadBreakpoints();
  };

  // 变量和调用栈只在调试进行时才有内容；断点和控制台各有自己的空状态
  const showSessionEmpty =
    !activeSession && (selectedPanel === "variables" || selectedPanel === "callstack");

  return (
    <div className="debug-panel">
      <DebugToolbar
        session={activeSession}
        starting={starting}
        onStart={handleStart}
        onContinue={handleContinue}
        onPause={handlePause}
        onStepOver={handleStepOver}
        onStepInto={handleStepInto}
        onStepOut={handleStepOut}
        onStop={handleStop}
        onRestart={handleRestart}
      />

      {startError && (
        <p className="debug-error" role="alert">
          启动失败：{startError}
        </p>
      )}

      {sessions.length > 0 && (
        <div className="debug-sessions">
          {sessions.map((session) => (
            <button
              type="button"
              key={session.id}
              className={`debug-session${session.id === activeSession?.id ? " active" : ""}`}
              aria-pressed={session.id === activeSession?.id}
              onClick={() => setActiveSession(session)}
            >
              <span className="debug-session-name" title={session.id}>
                {session.language}
              </span>
              <span className={`debug-session-state is-${session.state}`}>
                {STATE_LABELS[session.state]}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="debug-tabs" role="tablist" aria-label="调试视图">
        {TABS.map(({ id, label }) => {
          const count = id === "breakpoints" ? breakpoints.length : 0;
          return (
            <button
              type="button"
              key={id}
              id={`debug-tab-${id}`}
              role="tab"
              aria-selected={selectedPanel === id}
              aria-label={count > 0 ? `${label}，${count} 个` : undefined}
              className={`debug-tab${selectedPanel === id ? " active" : ""}`}
              onClick={() => selectPanel(id)}
            >
              {label}
              {count > 0 && <span className="debug-tab-count">{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="debug-content" role="tabpanel" aria-labelledby={`debug-tab-${selectedPanel}`}>
        {showSessionEmpty && (
          <div className="debug-empty">
            <McIcons.Debug size={20} className="debug-empty-icon" />
            <p className="debug-empty-text">没有正在进行的调试</p>
            <button
              type="button"
              className="mc-button mc-button--primary"
              onClick={handleStart}
              disabled={starting}
            >
              {starting ? "正在启动…" : "开始调试"}
            </button>
          </div>
        )}
        {!showSessionEmpty && selectedPanel === "variables" && (
          <VariablesView variables={EMPTY_VARIABLES} />
        )}
        {!showSessionEmpty && selectedPanel === "callstack" && (
          <CallStackView
            frames={EMPTY_STACK_FRAMES}
            onFrameClick={(frame) => {
              // TODO: 跳转到对应位置
              console.log("Navigate to frame:", frame);
            }}
          />
        )}
        {selectedPanel === "breakpoints" && (
          <BreakpointsView
            breakpoints={breakpoints}
            onToggle={async (bp) => {
              await window.mindcode.debug.toggleBreakpoint(bp.file, bp.line);
              loadBreakpoints();
            }}
            onRemove={async (bp) => {
              await window.mindcode.debug.removeBreakpoint(bp.id);
              loadBreakpoints();
            }}
          />
        )}
        {selectedPanel === "console" && (
          <DebugConsole
            session={activeSession}
            onEvaluate={async (expr) => {
              const result = await window.mindcode.debug.evaluate(expr);
              if (!result.success || !result.result) throw new Error(result.error || "求值失败");
              return result.result.value;
            }}
          />
        )}
      </div>
    </div>
  );
};

export default DebugPanel;
