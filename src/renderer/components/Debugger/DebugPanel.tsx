/**
 * 调试面板 - 主组件
 * 包含工具栏、变量、调用栈、断点等子面板
 */

import React, { useState, useEffect } from "react";
import { DebugToolbar } from "./DebugToolbar";
import { VariablesView } from "./VariablesView";
import { CallStackView } from "./CallStackView";
import { BreakpointsView } from "./BreakpointsView";
import { DebugConsole } from "./DebugConsole";
import type { Breakpoint, Variable, StackFrame } from "../../../core/debugger";
import type { DebugBreakpoint, DebugSessionInfo } from "@shared/types/ipc";
import "./DebugPanel.css";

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
  const [selectedPanel, setSelectedPanel] = useState<
    "variables" | "callstack" | "breakpoints" | "console"
  >("variables");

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

    const result = await window.mindcode.debug.start(config);
    if (result.success) {
      loadSessions();
    }
  };

  return (
    <div className="debug-panel">
      {/* 工具栏 */}
      <DebugToolbar
        session={activeSession}
        onStart={handleStart}
        onContinue={handleContinue}
        onPause={handlePause}
        onStepOver={handleStepOver}
        onStepInto={handleStepInto}
        onStepOut={handleStepOut}
        onStop={handleStop}
        onRestart={handleRestart}
      />

      {/* 会话选择 */}
      {sessions.length > 0 && (
        <div className="debug-sessions">
          {sessions.map((session) => (
            <div
              key={session.id}
              className={`session-item ${session.id === activeSession?.id ? "active" : ""}`}
              onClick={() => setActiveSession(session)}
            >
              <span className="session-name" title={session.id}>
                {session.language}
              </span>
              <span className={`session-state state-${session.state}`}>{session.state}</span>
            </div>
          ))}
        </div>
      )}

      {/* 标签页切换 */}
      <div className="debug-tabs">
        <button
          className={`tab ${selectedPanel === "variables" ? "active" : ""}`}
          onClick={() => setSelectedPanel("variables")}
        >
          Variables
        </button>
        <button
          className={`tab ${selectedPanel === "callstack" ? "active" : ""}`}
          onClick={() => setSelectedPanel("callstack")}
        >
          Call Stack
        </button>
        <button
          className={`tab ${selectedPanel === "breakpoints" ? "active" : ""}`}
          onClick={() => setSelectedPanel("breakpoints")}
        >
          Breakpoints
        </button>
        <button
          className={`tab ${selectedPanel === "console" ? "active" : ""}`}
          onClick={() => setSelectedPanel("console")}
        >
          Debug Console
        </button>
      </div>

      {/* 内容区域 */}
      <div className="debug-content">
        {selectedPanel === "variables" && (
          <VariablesView variables={EMPTY_VARIABLES} onRefresh={loadSessions} />
        )}
        {selectedPanel === "callstack" && (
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
            onRefresh={loadBreakpoints}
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
              return result.success && result.result ? result.result.value : "Error";
            }}
          />
        )}
      </div>

      {/* 空状态 */}
      {!activeSession && sessions.length === 0 && (
        <div className="debug-empty">
          <div className="empty-icon">🐛</div>
          <div className="empty-text">No active debug session</div>
          <button className="start-debug-btn" onClick={handleStart}>
            Start Debugging
          </button>
        </div>
      )}
    </div>
  );
};

export default DebugPanel;
