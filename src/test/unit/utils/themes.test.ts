/**
 * 主题运行时：默认主题（Obsidian）不写内联变量；其他主题写入推导出的 --mc-*；
 * 切换时不残留上一套主题的变量。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  MC_THEME_KEYS,
  applyTheme,
  createMcTokens,
  defaultThemeId,
  getTheme,
  themes,
} from "../../../renderer/utils/themes";
import { OBSIDIAN_MONACO_THEME } from "../../../renderer/services/monacoObsidianTheme";
import { norm, readText, rootVars } from "../styles/css-helpers";

vi.mock("monaco-editor", () => ({ editor: { setTheme: vi.fn(), defineTheme: vi.fn() } }));

const root = document.documentElement;

function inlineVars(): string[] {
  const names: string[] = [];
  for (let i = 0; i < root.style.length; i++) {
    if (root.style[i].startsWith("--")) names.push(root.style[i]);
  }
  return names.sort();
}

function theme(id: string): NonNullable<ReturnType<typeof getTheme>> {
  const found = getTheme(id);
  if (!found) throw new Error(`theme not found: ${id}`);
  return found;
}

describe("applyTheme", () => {
  beforeEach(() => {
    applyTheme(defaultThemeId);
    root.removeAttribute("style");
  });

  it("默认主题不写任何内联变量", () => {
    applyTheme("mindcode-dark");
    expect(inlineVars()).toEqual([]);
    expect(root.getAttribute("data-theme")).toBe("mindcode-dark");
    expect(root.getAttribute("data-theme-type")).toBe("dark");
  });

  it("切回默认主题时清掉上一套主题的变量", () => {
    applyTheme("dracula");
    expect(inlineVars().length).toBeGreaterThan(0);
    applyTheme("mindcode-dark");
    expect(inlineVars()).toEqual([]);
  });

  it("连续切换只留下当前主题的变量", () => {
    applyTheme("dracula");
    applyTheme("github-light");
    applyTheme("nord");
    const nord = theme("nord");
    const expected = new Set([
      ...Object.keys(nord.uiTokens),
      ...Object.keys(nord.designTokens),
      ...MC_THEME_KEYS,
    ]);
    expect(inlineVars()).toEqual([...expected].sort());
    expect(root.style.getPropertyValue("--mc-bg-editor")).toBe(
      nord.designTokens["--color-bg-base"],
    );
    expect(root.getAttribute("data-theme")).toBe("nord");
  });

  it("未知主题 id 不改动现状", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    applyTheme("dracula");
    const before = root.style.cssText;
    applyTheme("no-such-theme");
    expect(root.style.cssText).toBe(before);
    expect(root.getAttribute("data-theme")).toBe("dracula");
    warn.mockRestore();
  });

  it("浅色主题写入浅色的编辑器底色并标记类型", () => {
    applyTheme("github-light");
    expect(root.getAttribute("data-theme-type")).toBe("light");
    expect(root.style.getPropertyValue("--mc-bg-editor")).toBe(
      theme("github-light").designTokens["--color-bg-base"],
    );
  });
});

describe("createMcTokens", () => {
  it("每套主题都能推导出完整的 --mc-* 颜色", () => {
    for (const t of themes) {
      if (t.id === defaultThemeId) continue;
      const tokens = createMcTokens(t.designTokens, t.type);
      expect(Object.keys(tokens).sort(), t.id).toEqual([...MC_THEME_KEYS].sort());
      for (const [name, value] of Object.entries(tokens)) {
        expect(value, `${t.id} ${name}`).toBeTruthy();
      }
    }
  });

  it("浅色主题的悬停底和边框用黑色半透明", () => {
    const light = theme("github-light");
    const tokens = createMcTokens(light.designTokens, "light");
    expect(norm(tokens["--mc-bg-hover"])).toBe("rgba(0,0,0,0.045)");
    expect(norm(tokens["--mc-border-default"])).toBe("rgba(0,0,0,0.09)");
  });

  it("深色主题的悬停底和边框用白色半透明", () => {
    const dark = theme("dracula");
    const tokens = createMcTokens(dark.designTokens, "dark");
    expect(norm(tokens["--mc-bg-hover"])).toBe("rgba(255,255,255,0.045)");
    expect(norm(tokens["--mc-border-default"])).toBe("rgba(255,255,255,0.09)");
  });

  it("强调色上的文字按强调色的明暗取深色或白色", () => {
    const base = theme("dracula").designTokens;
    const onLight = createMcTokens({ ...base, "--color-accent-primary": "#f1fa8c" }, "dark");
    const onDark = createMcTokens({ ...base, "--color-accent-primary": "#1f3a8a" }, "dark");
    expect(norm(onLight["--mc-text-on-accent"])).toBe("#0b0c0e");
    expect(norm(onDark["--mc-text-on-accent"])).toBe("#ffffff");
  });

  it("MC_THEME_KEYS 里的名字都是 tokens.css 定义的", () => {
    const defined = rootVars(readText("src/renderer/styles/tokens.css"));
    expect(MC_THEME_KEYS.filter((name) => !(name in defined))).toEqual([]);
  });
});

describe("默认主题", () => {
  it("显示名是 MindCode Obsidian，id 不变，自身不带变量", () => {
    const obsidian = theme("mindcode-dark");
    expect(defaultThemeId).toBe("mindcode-dark");
    expect(obsidian.name).toBe("MindCode Obsidian");
    expect(obsidian.uiTokens).toEqual({});
    expect(obsidian.designTokens).toEqual({});
  });

  it("Monaco 默认主题底色等于 --mc-bg-editor", () => {
    const tokens = rootVars(readText("src/renderer/styles/tokens.css"));
    expect(norm(OBSIDIAN_MONACO_THEME.colors["editor.background"])).toBe(
      norm(tokens["--mc-bg-editor"]),
    );
  });
});
