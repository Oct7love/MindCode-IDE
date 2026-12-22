/**
 * “问题”面板：列出已打开文件在编辑器里的诊断（错误、警告、信息），按文件分组。
 * 数据来自 useMarkerStore，与状态栏的计数是同一份。
 */

import React, { useMemo, useState } from "react";
import { McIcons, type McIconProps } from "../McIcons";
import { useMarkerStore, type Problem, type ProblemSeverity } from "../../stores/useMarkerStore";
import "./DiagnosticsPanel.css";

interface DiagnosticsPanelProps {
  /** 工作区根目录；文件所在目录相对它显示 */
  workspaceRoot?: string;
  /** 行、列从 1 开始 */
  onJumpToLocation?: (file: string, line: number, column: number) => void;
}

type Filter = "all" | ProblemSeverity;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "error", label: "错误" },
  { id: "warning", label: "警告" },
  { id: "info", label: "信息" },
];

const SEVERITY_ICON: Record<ProblemSeverity, React.FC<McIconProps>> = {
  error: McIcons.ErrorCircle,
  warning: McIcons.Warning,
  info: McIcons.Info,
};

function splitPath(path: string, root?: string): { name: string; dir: string } {
  const parts = path.split(/[/\\]/);
  const name = parts.pop() || path;
  const rootParts = root ? root.split(/[/\\]/).filter(Boolean) : [];
  const dirParts = parts.filter(Boolean);
  const inside = rootParts.length > 0 && rootParts.every((part, i) => dirParts[i] === part);
  return { name, dir: inside ? dirParts.slice(rootParts.length).join("/") : parts.join("/") };
}

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  workspaceRoot,
  onJumpToLocation,
}) => {
  const problems = useMarkerStore((state) => state.problems);
  const errors = useMarkerStore((state) => state.errors);
  const warnings = useMarkerStore((state) => state.warnings);
  const [filter, setFilter] = useState<Filter>("all");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const groups = useMemo(() => {
    const byFile = new Map<string, Problem[]>();
    for (const problem of problems) {
      if (filter !== "all" && problem.severity !== filter) continue;
      const list = byFile.get(problem.file);
      if (list) list.push(problem);
      else byFile.set(problem.file, [problem]);
    }
    return [...byFile.entries()];
  }, [problems, filter]);

  const toggle = (file: string): void =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(file)) next.add(file);
      return next;
    });

  return (
    <div className="diagnostics-panel">
      <div className="diagnostics-toolbar">
        <div className="diagnostics-filters">
          {FILTERS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={`filter-btn${filter === id ? " active" : ""}`}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="diagnostics-stats">
          <span className="stat-item stat-item--error" title="错误">
            <McIcons.ErrorCircle size={13} />
            <span data-testid="diagnostics-errors">{errors}</span>
          </span>
          <span className="stat-item stat-item--warning" title="警告">
            <McIcons.Warning size={13} />
            <span data-testid="diagnostics-warnings">{warnings}</span>
          </span>
        </div>
      </div>

      <div className="diagnostics-list">
        {groups.length === 0 ? (
          <div className="diagnostics-empty">
            {problems.length === 0 ? "没有发现问题" : "没有符合筛选条件的问题"}
          </div>
        ) : (
          groups.map(([file, list]) => {
            const { name, dir } = splitPath(file, workspaceRoot);
            const expanded = !collapsed.has(file);
            return (
              <div key={file} className="diagnostics-file-group">
                <button
                  type="button"
                  className="file-header"
                  aria-expanded={expanded}
                  title={file}
                  onClick={() => toggle(file)}
                >
                  {expanded ? (
                    <McIcons.ChevronDown size={12} />
                  ) : (
                    <McIcons.ChevronRight size={12} />
                  )}
                  <span className="file-name">{name}</span>
                  <span className="file-dir">{dir}</span>
                  <span className="file-count">{list.length}</span>
                </button>

                {expanded &&
                  list.map((problem, index) => {
                    const Icon = SEVERITY_ICON[problem.severity];
                    return (
                      <button
                        key={index}
                        type="button"
                        className={`diagnostic-item diagnostic-item--${problem.severity}`}
                        onClick={() => onJumpToLocation?.(file, problem.line, problem.column)}
                      >
                        <Icon size={13} />
                        <span className="diagnostic-message">{problem.message}</span>
                        {problem.source && (
                          <span className="diagnostic-source">{problem.source}</span>
                        )}
                        <span className="diagnostic-location">
                          第 {problem.line} 行，第 {problem.column} 列
                        </span>
                      </button>
                    );
                  })}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
