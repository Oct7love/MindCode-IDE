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
  legible,
  themes,
} from "../../../renderer/utils/themes";
import { OBSIDIAN_MONACO_THEME } from "../../../renderer/services/monacoObsidianTheme";
import { contrast, luminance, norm, readText, rootVars } from "../styles/css-helpers";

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

  it("不直接设置 Monaco 主题（由 CodeEditor 负责），只发出 theme-changed 事件", async () => {
    const monaco = await import("monaco-editor");
    vi.mocked(monaco.editor.setTheme).mockClear();
    const seen: string[] = [];
    const onChange = (e: Event): void => {
      seen.push((e as CustomEvent<{ themeId: string }>).detail.themeId);
    };
    window.addEventListener("theme-changed", onChange);
    applyTheme("dracula");
    await new Promise((resolve) => setTimeout(resolve, 0));
    window.removeEventListener("theme-changed", onChange);
    expect(seen).toEqual(["dracula"]);
    expect(monaco.editor.setTheme).not.toHaveBeenCalled();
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

  it("高对比浅色主题按底色明暗取墨色：悬停底是黑色半透明", () => {
    const hcLight = theme("hc-light");
    const tokens = createMcTokens(hcLight.designTokens, hcLight.type);
    expect(norm(tokens["--mc-bg-hover"])).toBe("rgba(0,0,0,0.045)");
    expect(norm(tokens["--mc-bg-pressed"])).toBe("rgba(0,0,0,0.06)");
  });

  it("高对比主题的边框与浮层外框环用主题自己的实色边框，浅色浮层不用深色重阴影和白描边", () => {
    const light = createMcTokens(theme("github-light").designTokens, "light");
    expect(norm(light["--mc-shadow-overlay"])).toContain("0001pxrgba(0,0,0,0.08)");
    expect(norm(light["--mc-shadow-overlay"])).not.toContain("255,255,255");

    for (const id of ["hc-black", "hc-light"]) {
      const hc = theme(id);
      const tokens = createMcTokens(hc.designTokens, hc.type);
      for (const name of ["--mc-border-subtle", "--mc-border-default", "--mc-border-strong"]) {
        expect(tokens[name], `${id} ${name}`).toBe(hc.designTokens["--color-border"]);
      }
      expect(tokens["--mc-shadow-overlay"], `${id} shadow`).toContain(
        `0 0 0 1px ${hc.designTokens["--color-border"]}`,
      );
    }
  });

  it("浅色底的主题换用深一档的语义色，在编辑器底色上不低于 4.5:1", () => {
    const lightThemes = themes.filter((t) => t.type === "light" || t.id === "hc-light");
    expect(lightThemes.length).toBeGreaterThan(10);
    for (const t of lightThemes) {
      const tokens = createMcTokens(t.designTokens, t.type);
      const bg = tokens["--mc-bg-editor"];
      if (!/^#[0-9a-f]{6}$/i.test(bg)) continue;
      for (const name of ["--mc-success", "--mc-warning", "--mc-danger"]) {
        expect(contrast(tokens[name], bg), `${t.id} ${name}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("深色底的主题沿用 tokens.css 的语义色", () => {
    const defined = rootVars(readText("src/renderer/styles/tokens.css"));
    const tokens = createMcTokens(theme("dracula").designTokens, "dark");
    for (const name of [
      "--mc-success",
      "--mc-success-bg",
      "--mc-warning",
      "--mc-warning-bg",
      "--mc-danger",
      "--mc-danger-bg",
    ]) {
      expect(norm(tokens[name]), name).toBe(norm(defined[name]));
    }
  });

  it("默认主题下聊天代码块的语法色与编辑器的 Obsidian 配色一致", () => {
    const tokens = rootVars(readText("src/renderer/styles/tokens.css"));
    const rule = (token: string): string | undefined =>
      OBSIDIAN_MONACO_THEME.rules.find((r) => r.token === token)?.foreground?.toLowerCase();
    for (const name of [
      "keyword",
      "string",
      "number",
      "comment",
      "function",
      "variable",
      "operator",
    ]) {
      expect(norm(tokens[`--mc-syntax-${name}`]).replace("#", ""), name).toBe(rule(name));
    }
  });

  it("浅色底的主题换用深色的语法色，在编辑器底色上不低于 4.5:1；深色底沿用 tokens.css 的", () => {
    const SYNTAX = ["keyword", "string", "number", "comment", "function", "variable", "operator"];
    const defaults = rootVars(readText("src/renderer/styles/tokens.css"));
    for (const theme of themes) {
      if (theme.id === "mindcode-dark") continue;
      const mc = createMcTokens(theme.designTokens, theme.type);
      const bg = mc["--mc-bg-editor"];
      if (!/^#[0-9a-f]{6}$/i.test(bg)) continue;
      const light = contrast("#000000", bg) > contrast("#ffffff", bg);
      for (const name of SYNTAX) {
        const key = `--mc-syntax-${name}`;
        if (light) expect(contrast(mc[key], bg), `${theme.id} ${name}`).toBeGreaterThanOrEqual(4.5);
        else expect(norm(mc[key]), `${theme.id} ${name}`).toBe(norm(defaults[key]));
      }
    }
  });

  it("三级文字在每一层底色上都不低于 4.5:1", () => {
    const surfaces = ["app", "sidebar", "editor", "input", "composer", "elevated", "overlay"];
    for (const t of themes) {
      if (t.id === defaultThemeId) continue;
      const mc = createMcTokens(t.designTokens, t.type);
      for (const level of ["primary", "secondary", "muted"]) {
        for (const surface of surfaces) {
          const bg = mc[`--mc-bg-${surface}`];
          if (!/^#[0-9a-f]{6}$/i.test(bg)) continue;
          const ratio = contrast(mc[`--mc-text-${level}`], bg);
          expect(ratio, `${t.id} ${level} on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("浅色主题里可输入、可点的表面用最亮的底色，不再是发灰的一块；高对比主题不变", () => {
    const lifted = ["--mc-bg-composer", "--mc-bg-input", "--mc-bg-elevated", "--mc-bg-overlay"];
    for (const t of themes) {
      if (t.id === defaultThemeId || t.type === "dark") continue;
      const mc = createMcTokens(t.designTokens, t.type);
      const [editor, chrome] = [mc["--mc-bg-editor"], mc["--mc-bg-app"]];
      const expected =
        t.type === "hc"
          ? t.designTokens["--color-bg-elevated"]
          : luminance(editor) >= luminance(chrome)
            ? editor
            : chrome;
      for (const name of lifted) expect(mc[name], `${t.id} ${name}`).toBe(expected);
    }
  });

  it("MC_THEME_KEYS 里的名字都是 tokens.css 定义的", () => {
    const defined = rootVars(readText("src/renderer/styles/tokens.css"));
    expect(MC_THEME_KEYS.filter((name) => !(name in defined))).toEqual([]);
  });
});

describe("legible", () => {
  it("已经够清楚的颜色原样返回，不是 #rrggbb 的也不动", () => {
    expect(legible("#858d9f", ["#0b0c0e", "#1d2029"])).toBe("#858d9f");
    expect(legible("rgba(0, 0, 0, 0.5)", ["#ffffff"])).toBe("rgba(0, 0, 0, 0.5)");
  });

  it("不够时向黑（浅底）或向白（深底）补到对全部底色都达标", () => {
    const onLight = legible("#b4b4b4", ["#ffffff", "#fafafa"]);
    expect(luminance(onLight)).toBeLessThan(luminance("#b4b4b4"));
    expect(contrast(onLight, "#fafafa")).toBeGreaterThanOrEqual(4.5);
    const onDark = legible("#4c566a", ["#2e3440", "#3b4252"]);
    expect(luminance(onDark)).toBeGreaterThan(luminance("#4c566a"));
    expect(contrast(onDark, "#3b4252")).toBeGreaterThanOrEqual(4.5);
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
