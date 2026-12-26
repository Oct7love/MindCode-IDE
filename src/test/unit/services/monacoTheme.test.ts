import { describe, it, expect } from "vitest";
import {
  buildMonacoTheme,
  monacoThemeName,
  overlayColors,
  toMonacoHex,
} from "../../../renderer/services/monacoTheme";
import { OBSIDIAN_PALETTE } from "../../../renderer/services/monacoObsidianTheme";

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

describe("toMonacoHex", () => {
  it("十六进制原样通过，三位写法展开", () => {
    expect(toMonacoHex("#13151A")).toBe("#13151A");
    expect(toMonacoHex("#abc")).toBe("#aabbcc");
    expect(toMonacoHex("#7c86ff38")).toBe("#7c86ff38");
  });

  it("rgb() 与 rgba() 转成十六进制，透明度进到最后两位", () => {
    expect(toMonacoHex("rgb(40, 42, 54)")).toBe("#282a36");
    expect(toMonacoHex("rgba(255, 255, 255, 0.06)")).toBe("#ffffff0f");
    expect(toMonacoHex("rgba(0,0,0,0.5)")).toBe("#00000080");
    expect(toMonacoHex("rgba(124, 134, 255, 1)")).toBe("#7c86ff");
  });

  it("认不出的写法返回 null，而不是把非法颜色交给 Monaco", () => {
    expect(toMonacoHex("")).toBeNull();
    expect(toMonacoHex("color-mix(in srgb, #bd93f9 22%, transparent)")).toBeNull();
    expect(toMonacoHex("var(--mc-accent)")).toBeNull();
    expect(toMonacoHex("transparent")).toBeNull();
  });
});

describe("monacoThemeName", () => {
  it("默认主题用固定名字，其他主题带前缀", () => {
    expect(monacoThemeName("mindcode-dark")).toBe("mindcode-dark");
    expect(monacoThemeName("dracula")).toBe("mindcode-dracula");
  });
});

describe("buildMonacoTheme", () => {
  const dracula: Record<string, string> = {
    "--mc-bg-editor": "#282a36",
    "--mc-bg-overlay": "#343746",
    "--mc-text-primary": "#ffffff",
    "--mc-editor-text": "#f8f8f2",
    "--mc-text-secondary": "#6272a4",
    "--mc-editor-line-number": "#6272a4",
    "--mc-accent": "#bd93f9",
    "--mc-border-default": "rgba(255, 255, 255, 0.09)",
    "--mc-bg-selection": "color-mix(in srgb, #bd93f9 22%, transparent)",
  };
  const read = (vars: Record<string, string>) => (name: string) => vars[name] ?? "";

  it("深色底用 vs-dark 为基础，编辑器底色等于 --mc-bg-editor", () => {
    const theme = buildMonacoTheme(read(dracula));
    expect(theme.base).toBe("vs-dark");
    expect(theme.inherit).toBe(true);
    expect(theme.colors["editor.background"]).toBe("#282a36");
    expect(theme.colors["editorGutter.background"]).toBe("#282a36");
    expect(theme.colors["editor.foreground"]).toBe("#f8f8f2");
    expect(theme.colors["editorCursor.foreground"]).toBe("#bd93f9");
  });

  it("浅色底用 vs 为基础", () => {
    const theme = buildMonacoTheme(
      read({ ...dracula, "--mc-bg-editor": "#ffffff", "--mc-text-primary": "#24292f" }),
    );
    expect(theme.base).toBe("vs");
    expect(theme.colors["editor.background"]).toBe("#ffffff");
  });

  it("交给 Monaco 的颜色全部是十六进制；转不了的项直接省略", () => {
    const theme = buildMonacoTheme(read(dracula));
    for (const [key, value] of Object.entries(theme.colors)) {
      expect(value, key).toMatch(HEX);
    }
    expect(theme.colors["editorWidget.border"]).toBe("#ffffff17");
  });

  it("浮层的键与默认主题是同一组：其他主题下补全、悬停、菜单不会退回 Monaco 自带的配色", () => {
    const light = {
      "--mc-bg-editor": "#ffffff",
      "--mc-bg-overlay": "#f6f8fa",
      "--mc-bg-input": "#ffffff",
      "--mc-bg-hover": "rgba(0, 0, 0, 0.045)",
      "--mc-text-primary": "#24292f",
      "--mc-text-secondary": "#57606a",
      "--mc-text-muted": "#6e7781",
      "--mc-accent": "#0969da",
      "--mc-border-default": "rgba(0, 0, 0, 0.09)",
      "--mc-border-subtle": "rgba(0, 0, 0, 0.06)",
      "--mc-border-focus": "rgba(9, 105, 218, 0.48)",
      "--mc-danger": "#cf222e",
      "--mc-warning": "#9a6700",
      "--mc-success": "#1a7f37",
      "--mc-success-bg": "rgba(26, 127, 55, 0.11)",
      "--mc-danger-bg": "rgba(207, 34, 46, 0.11)",
      // 取到的是没解析的写法：选区与当前项的底色要能从强调色自己算出来
      "--mc-bg-active": "color-mix(in srgb, #0969da 13%, transparent)",
      "--mc-bg-selection": "color-mix(in srgb, #0969da 22%, transparent)",
    };
    const theme = buildMonacoTheme(read(light));
    const overlayKeys = Object.keys(overlayColors(OBSIDIAN_PALETTE));
    expect(overlayKeys.length).toBeGreaterThan(40);
    for (const key of overlayKeys) expect(theme.colors[key], key).toMatch(HEX);
    for (const key of [
      "editorWidget.background",
      "editorSuggestWidget.background",
      "editorHoverWidget.background",
      "menu.background",
      "quickInput.background",
    ]) {
      expect(theme.colors[key], key).toBe("#f6f8fa");
    }
    expect(theme.colors["editorSuggestWidget.foreground"]).toBe("#24292f");
    expect(theme.colors["editorSuggestWidget.selectedBackground"]).toBe("#0969da21");
    expect(theme.colors["editor.selectionBackground"]).toBe("#0969da38");
    expect(theme.colors["editorError.foreground"]).toBe("#cf222e");
  });

  it("读不到底色时退回默认的深色底，不抛错", () => {
    const theme = buildMonacoTheme(() => "");
    expect(theme.base).toBe("vs-dark");
    expect(theme.colors["editor.background"]).toMatch(HEX);
  });
});
