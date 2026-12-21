/**
 * 编辑器诊断（错误 / 警告）的计数。
 * 由 CodeEditor 订阅 Monaco 的 marker 变化后写入，状态栏只读这里，不直接依赖 Monaco。
 */
import { create } from "zustand";

export interface MarkerCounts {
  errors: number;
  warnings: number;
}

interface MarkerState extends MarkerCounts {
  setCounts: (counts: MarkerCounts) => void;
}

/** Monaco 的 MarkerSeverity：Error = 8，Warning = 4 */
const SEVERITY_ERROR = 8;
const SEVERITY_WARNING = 4;

export function countMarkers(markers: { severity: number }[]): MarkerCounts {
  let errors = 0;
  let warnings = 0;
  for (const marker of markers) {
    if (marker.severity === SEVERITY_ERROR) errors++;
    else if (marker.severity === SEVERITY_WARNING) warnings++;
  }
  return { errors, warnings };
}

export const useMarkerStore = create<MarkerState>((set) => ({
  errors: 0,
  warnings: 0,
  setCounts: ({ errors, warnings }) => set({ errors, warnings }),
}));
