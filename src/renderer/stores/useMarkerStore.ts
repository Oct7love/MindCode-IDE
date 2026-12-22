/**
 * 编辑器诊断（错误 / 警告 / 信息）。
 * 由 CodeEditor 订阅 Monaco 的 marker 变化后写入；状态栏读计数，“问题”面板读列表，
 * 两者来自同一次写入，不会互相矛盾。这里不直接依赖 Monaco。
 */
import { create } from "zustand";

export type ProblemSeverity = "error" | "warning" | "info";

export interface Problem {
  /** 文件的绝对路径 */
  file: string;
  severity: ProblemSeverity;
  message: string;
  /** 从 1 开始 */
  line: number;
  /** 从 1 开始 */
  column: number;
  source?: string;
}

export interface MarkerCounts {
  errors: number;
  warnings: number;
}

/** Monaco 的 IMarker 里用到的字段 */
export interface MarkerLike {
  resource: { toString(): string };
  severity: number;
  message: string;
  startLineNumber: number;
  startColumn: number;
  source?: string;
}

/** Monaco 的 MarkerSeverity：Error = 8，Warning = 4，Info = 2；Hint = 1 不列出 */
const SEVERITY: Record<number, ProblemSeverity> = { 8: "error", 4: "warning", 2: "info" };

/**
 * 把 Monaco 的 marker 转成问题列表。`pathOf` 把模型地址换成文件路径，
 * 换不出来的（不是用户打开的文件）不列出。同一文件内按行号排序。
 */
export function toProblems(
  markers: MarkerLike[],
  pathOf: (uri: string) => string | undefined,
): Problem[] {
  const byFile = new Map<string, Problem[]>();
  for (const marker of markers) {
    const severity = SEVERITY[marker.severity];
    const file = severity && pathOf(marker.resource.toString());
    if (!severity || !file) continue;
    const problem: Problem = {
      file,
      severity,
      message: marker.message,
      line: marker.startLineNumber,
      column: marker.startColumn,
    };
    if (marker.source) problem.source = marker.source;
    const list = byFile.get(file);
    if (list) list.push(problem);
    else byFile.set(file, [problem]);
  }
  return [...byFile.values()].flatMap((list) =>
    list.sort((a, b) => a.line - b.line || a.column - b.column),
  );
}

export function countProblems(problems: Pick<Problem, "severity">[]): MarkerCounts {
  let errors = 0;
  let warnings = 0;
  for (const problem of problems) {
    if (problem.severity === "error") errors++;
    else if (problem.severity === "warning") warnings++;
  }
  return { errors, warnings };
}

interface MarkerState extends MarkerCounts {
  problems: Problem[];
  setProblems: (problems: Problem[]) => void;
}

export const useMarkerStore = create<MarkerState>((set, get) => ({
  problems: [],
  errors: 0,
  warnings: 0,
  setProblems: (problems) => {
    // Monaco 的 marker 事件很频繁，多数时候前后都是“没有问题”，这时不通知订阅者
    if (problems.length === 0 && get().problems.length === 0) return;
    set({ problems, ...countProblems(problems) });
  },
}));
