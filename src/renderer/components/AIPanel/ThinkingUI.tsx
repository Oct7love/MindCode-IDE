/**
 * 结构化的思考显示：状态条、可折叠的思路、动作轨迹和最终回答。
 * 都是 11.5px 的低干扰追踪条，图标与状态标记和工具调用共用。
 */
import React, { useState, useMemo } from "react";
import { McIcons, type McIconProps } from "../McIcons";
import { StatusMark } from "./StatusMark";
import "./ToolBlock.css";
import "./ThinkingUI.css";

// Types
export interface ThinkingUIOutput {
  ui: {
    title: string;
    mode: "thinking" | "answering" | "done";
    model: string;
    language: string;
    time_ms: number;
  };
  thought_summary: string[];
  trace: TraceEvent[];
  final_answer: string;
}

export interface TraceEvent {
  stage: "read" | "analyze" | "search" | "plan" | "edit" | "test" | "answer";
  label: string;
  status: "running" | "ok" | "warn" | "fail";
}

interface ThinkingUIProps {
  data: Partial<ThinkingUIOutput>;
  isStreaming?: boolean;
  startTime?: number;
  renderMarkdown?: (content: string) => React.ReactNode;
}

const STAGE_ICONS: Record<TraceEvent["stage"], React.FC<McIconProps>> = {
  read: McIcons.File,
  analyze: McIcons.Search,
  search: McIcons.Search,
  plan: McIcons.ListChecks,
  edit: McIcons.Pencil,
  test: McIcons.Check,
  answer: McIcons.Message,
};

/**
 * 思考状态条
 */
export const ThinkingHeader: React.FC<{
  title: string;
  mode: "thinking" | "answering" | "done";
  timeMs: number;
  model?: string;
  isStreaming?: boolean;
}> = ({ title, mode, timeMs, model, isStreaming }) => {
  const [elapsed, setElapsed] = useState(0);

  // 实时计时
  React.useEffect(() => {
    if (!isStreaming || mode === "done") return;
    const start = Date.now() - timeMs;
    const timer = setInterval(() => {
      setElapsed(Date.now() - start);
    }, 100);
    return () => clearInterval(timer);
  }, [isStreaming, mode, timeMs]);

  const displayTime = mode === "done" ? timeMs : elapsed;
  const timeStr = displayTime > 0 ? `${(displayTime / 1000).toFixed(1)}s` : "";

  return (
    <div className={`thinking-header thinking-mode-${mode}`}>
      <StatusMark status={mode === "done" ? "success" : "running"} />
      <span className="thinking-title">{title}</span>
      {timeStr && <span className="thinking-time">{timeStr}</span>}
      {model && <span className="thinking-model">{model}</span>}
    </div>
  );
};

/**
 * 可折叠的思路
 */
export const ThoughtSummary: React.FC<{
  thoughts: string[];
  defaultExpanded?: boolean;
}> = ({ thoughts, defaultExpanded = false }) => {
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!thoughts || thoughts.length === 0) return null;

  return (
    <div className={`thought-summary${expanded ? " expanded" : ""}`}>
      <button
        type="button"
        className="thought-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <McIcons.ChevronRight size={11} className="thought-arrow" />
        <span className="thought-label">思路</span>
        <span className="thought-count">{thoughts.length} 步</span>
      </button>
      {expanded && (
        <ol className="thought-list">
          {thoughts.map((thought, i) => (
            <li key={i} className="thought-item">
              {thought}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

/**
 * 动作轨迹
 */
export const TraceTimeline: React.FC<{
  trace: TraceEvent[];
  compact?: boolean;
}> = ({ trace, compact = false }) => {
  if (!trace || trace.length === 0) return null;

  return (
    <div className={`trace-timeline${compact ? " trace-compact" : ""}`}>
      {trace.map((event, i) => {
        const Icon = STAGE_ICONS[event.stage] ?? McIcons.Sparkle;
        return (
          <div key={i} className="trace-event">
            <Icon size={12} />
            <span className="trace-label">{event.label}</span>
            <StatusMark status={event.status} />
          </div>
        );
      })}
    </div>
  );
};

/**
 * 完整的 Thinking UI 组件
 */
export const ThinkingUI: React.FC<ThinkingUIProps> = ({
  data,
  isStreaming = false,
  startTime,
  renderMarkdown,
}) => {
  const ui = data.ui || {
    title: "思考中",
    mode: "thinking",
    model: "",
    language: "",
    time_ms: 0,
  };
  const thoughts = data.thought_summary || [];
  const trace = data.trace || [];
  const answer = data.final_answer || "";

  // 计算实时耗时
  const timeMs = useMemo(() => {
    if (ui.time_ms > 0) return ui.time_ms;
    if (startTime) return Date.now() - startTime;
    return 0;
  }, [ui.time_ms, startTime]);

  return (
    <div className="thinking-ui">
      <ThinkingHeader
        title={ui.title}
        mode={ui.mode}
        timeMs={timeMs}
        model={ui.model}
        isStreaming={isStreaming}
      />

      {thoughts.length > 0 && <ThoughtSummary thoughts={thoughts} />}

      {trace.length > 0 && <TraceTimeline trace={trace} compact={trace.length > 6} />}

      {answer && (
        <div className="thinking-answer">
          {renderMarkdown ? (
            renderMarkdown(answer)
          ) : (
            <div className="thinking-answer-text">{answer}</div>
          )}
        </div>
      )}
    </div>
  );
};

export default ThinkingUI;
