/**
 * tokens.css 是 --mc-* 的唯一来源：数值与规格第四节一致（两个文字色按 2026-12-22 批复），
 * 文字对比度达标，且全仓没有第二处定义或未定义的引用。
 */
import { describe, it, expect } from "vitest";
import {
  contrast,
  norm,
  readText,
  reachableCss,
  reachableFiles,
  rootVars,
  stripComments,
} from "./css-helpers";

const TOKENS_FILE = "src/renderer/styles/tokens.css";

const SPEC: Record<string, string> = {
  "--mc-bg-app": "#0B0C0E",
  "--mc-bg-sidebar": "#0F1115",
  "--mc-bg-editor": "#13151A",
  "--mc-bg-composer": "#161922",
  "--mc-bg-elevated": "#181B22",
  "--mc-bg-overlay": "#1D2029",
  "--mc-bg-hover": "rgba(255, 255, 255, 0.045)",
  "--mc-bg-active": "rgba(124, 134, 255, 0.13)",
  "--mc-bg-selection": "rgba(124, 134, 255, 0.22)",
  "--mc-text-primary": "#ECEEF4",
  "--mc-text-secondary": "#A6ADBC",
  "--mc-text-muted": "#858D9F",
  "--mc-border-subtle": "rgba(255, 255, 255, 0.06)",
  "--mc-border-default": "rgba(255, 255, 255, 0.09)",
  "--mc-border-strong": "rgba(255, 255, 255, 0.14)",
  "--mc-border-focus": "rgba(124, 134, 255, 0.48)",
  "--mc-accent": "#7C86FF",
  "--mc-accent-hover": "#8E97FF",
  "--mc-accent-subtle": "rgba(124, 134, 255, 0.14)",
  "--mc-text-on-accent": "#0B0C0E",
  "--mc-success": "#3FB950",
  "--mc-success-bg": "rgba(63, 185, 80, 0.11)",
  "--mc-warning": "#D29922",
  "--mc-warning-bg": "rgba(210, 153, 34, 0.12)",
  "--mc-danger": "#F85149",
  "--mc-danger-bg": "rgba(248, 81, 73, 0.11)",
  "--mc-fs-xs": "11px",
  "--mc-fs-sm": "12px",
  "--mc-fs-base": "12.75px",
  "--mc-fs-code": "13px",
  "--mc-fs-md": "14px",
  "--mc-fs-lg": "20px",
  "--mc-space-1": "4px",
  "--mc-space-2": "8px",
  "--mc-space-3": "12px",
  "--mc-space-4": "16px",
  "--mc-space-6": "24px",
  "--mc-radius-sm": "4px",
  "--mc-radius-md": "6px",
  "--mc-radius-lg": "8px",
  "--mc-radius-xl": "10px",
  "--mc-shadow-overlay": "0 14px 38px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(255, 255, 255, 0.08)",
  "--mc-focus-ring": "0 0 0 3px rgba(124, 134, 255, 0.09)",
  "--mc-duration-fast": "120ms",
  "--mc-duration-normal": "180ms",
  "--mc-ease": "cubic-bezier(0.16, 1, 0.3, 1)",
  "--mc-titlebar-height": "36px",
  "--mc-activitybar-width": "44px",
  "--mc-explorer-width": "228px",
  "--mc-aipanel-width": "368px",
  "--mc-editor-min-width": "380px",
  "--mc-tabbar-height": "34px",
  "--mc-breadcrumb-height": "28px",
  "--mc-statusbar-height": "24px",
  // 规格正文里给出、在此补成具名变量的值
  "--mc-bg-input": "#14171F",
  "--mc-bg-pressed": "rgba(255, 255, 255, 0.06)",
  "--mc-bg-scrim": "rgba(0, 0, 0, 0.5)",
  "--mc-text-prose": "#D4D8E4",
  "--mc-editor-line-number": "#4B5263",
  "--mc-border-faint": "rgba(255, 255, 255, 0.045)",
  "--mc-space-0-5": "2px",
  "--mc-space-1-5": "6px",
  "--mc-space-5": "20px",
  "--mc-space-8": "32px",
};

const TEXT = ["--mc-text-primary", "--mc-text-secondary", "--mc-text-muted"];
const BACKGROUNDS = [
  "--mc-bg-app",
  "--mc-bg-sidebar",
  "--mc-bg-editor",
  "--mc-bg-input",
  "--mc-bg-composer",
  "--mc-bg-elevated",
  "--mc-bg-overlay",
];

describe("tokens.css", () => {
  const vars = rootVars(readText(TOKENS_FILE));

  it("规格第四节的变量逐字一致", () => {
    for (const [name, value] of Object.entries(SPEC)) {
      expect(norm(vars[name]), name).toBe(norm(value));
    }
  });

  it("字体栈以 Inter 开头，并在 SF Pro Text 之后带上 Segoe UI", () => {
    expect(vars["--mc-font-sans"]).toMatch(/^['"]Inter['"],/);
    expect(vars["--mc-font-sans"]).toMatch(/SF Pro Text['"],\s*['"]Segoe UI/);
    expect(vars["--mc-font-mono"]).toMatch(/^['"]JetBrains Mono['"],/);
  });

  it("三级文字在所有底色上不低于 4.5:1", () => {
    for (const fg of TEXT) {
      for (const bg of BACKGROUNDS) {
        expect(contrast(vars[fg], vars[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("三级文字之间保持梯度", () => {
    const bg = vars["--mc-bg-editor"];
    const [primary, secondary, muted] = TEXT.map((name) => contrast(vars[name], bg));
    expect(primary / secondary).toBeGreaterThanOrEqual(1.3);
    expect(secondary / muted).toBeGreaterThanOrEqual(1.3);
  });

  it("包含减少动态效果的媒体查询", () => {
    expect(readText(TOKENS_FILE)).toContain("prefers-reduced-motion: reduce");
  });
});

describe("--mc-* 的唯一性", () => {
  const defined = rootVars(readText(TOKENS_FILE));

  it("--mc-* 只在 tokens.css 里定义", () => {
    const offenders = reachableCss()
      .filter((file) => file !== TOKENS_FILE)
      .filter((file) => /(^|[;{\s])--mc-[\w-]+\s*:/.test(stripComments(readText(file))));
    expect(offenders).toEqual([]);
  });

  it("强调色当文字、图标用时写 --mc-accent-text；默认主题里两者同值", () => {
    expect(norm(defined["--mc-accent-text"])).toBe(norm(defined["--mc-accent"]));
    const offenders = reachableCss().filter((file) =>
      /(^|[;{\s])color:\s*var\(--mc-accent\)/.test(stripComments(readText(file))),
    );
    expect(offenders).toEqual([]);
  });

  it("引用的 --mc-* 都已定义", () => {
    const missing = new Set<string>();
    for (const file of reachableFiles()) {
      const raw = readText(file);
      const text = file.endsWith(".css") ? stripComments(raw) : raw;
      for (const m of text.matchAll(/var\(\s*(--mc-[\w-]+)/g)) {
        if (!(m[1] in defined)) missing.add(`${m[1]} (${file})`);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
