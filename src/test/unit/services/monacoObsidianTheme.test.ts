import { describe, it, expect } from "vitest";
import { OBSIDIAN_MONACO_THEME } from "../../../renderer/services/monacoObsidianTheme";
import { norm, readText, rootVars } from "../styles/css-helpers";

const colors = OBSIDIAN_MONACO_THEME.colors;
const tokens = rootVars(readText("src/renderer/styles/tokens.css"));
const same = (key: string, token: string): void =>
  expect(norm(colors[key]), key).toBe(norm(tokens[token]));

describe("Obsidian 编辑器配色", () => {
  it("底色类与 --mc-bg-editor 一致", () => {
    for (const key of ["editor.background", "editorGutter.background", "minimap.background"]) {
      same(key, "--mc-bg-editor");
    }
  });

  it("行号、光标与变量一致；当前行行号用规格指定的 #9BA1B0", () => {
    same("editorLineNumber.foreground", "--mc-editor-line-number");
    same("editor.foreground", "--mc-editor-text");
    same("editorCursor.foreground", "--mc-accent");
    expect(norm(colors["editorLineNumber.activeForeground"])).toBe("#9ba1b0");
  });

  it("当前行与选区按规格：2.5% 白、22% 强调色", () => {
    expect(norm(colors["editor.lineHighlightBackground"])).toBe("#ffffff06");
    expect(norm(colors["editor.selectionBackground"])).toBe("#7c86ff38");
    expect(norm(colors["editor.inactiveSelectionBackground"])).toBe("#7c86ff1f");
  });

  it("浮层用 --mc-bg-overlay，窥视编辑器用 --mc-bg-sidebar", () => {
    for (const key of [
      "editorWidget.background",
      "editorSuggestWidget.background",
      "editorHoverWidget.background",
      "peekViewResult.background",
      "peekViewTitle.background",
    ]) {
      same(key, "--mc-bg-overlay");
    }
    same("peekViewEditor.background", "--mc-bg-sidebar");
  });

  it("各种浮层（补全、悬停、查找、右键菜单、快速输入、窥视）的底色都是 --mc-bg-overlay，文字是主文字色", () => {
    for (const key of [
      "editorWidget.background",
      "editorSuggestWidget.background",
      "editorHoverWidget.background",
      "menu.background",
      "quickInput.background",
      "peekViewResult.background",
      "peekViewTitle.background",
    ]) {
      same(key, "--mc-bg-overlay");
    }
    for (const key of [
      "editorWidget.foreground",
      "editorSuggestWidget.foreground",
      "editorHoverWidget.foreground",
      "menu.foreground",
      "quickInput.foreground",
      "input.foreground",
    ]) {
      same(key, "--mc-text-primary");
    }
    same("input.background", "--mc-bg-input");
    same("input.placeholderForeground", "--mc-text-muted");
  });

  it("浮层里的当前项用强调色的淡底，命中的字用强调色；焦点边框是焦点色", () => {
    for (const key of [
      "editorSuggestWidget.selectedBackground",
      "list.activeSelectionBackground",
      "list.focusBackground",
      "menu.selectionBackground",
      "quickInputList.focusBackground",
      "inputOption.activeBackground",
    ]) {
      expect(norm(colors[key]), key).toBe("#7c86ff21");
    }
    for (const key of ["editorSuggestWidget.highlightForeground", "list.highlightForeground"]) {
      same(key, "--mc-accent");
    }
    expect(norm(colors.focusBorder)).toBe("#7c86ff7a");
    expect(norm(colors["list.hoverBackground"])).toBe("#ffffff0b");
  });

  it("错误与警告的波浪线用语义色，不靠样式表里的图片", () => {
    same("editorError.foreground", "--mc-danger");
    same("editorWarning.foreground", "--mc-warning");
    same("editorInfo.foreground", "--mc-accent");
  });

  it("Diff 红绿与滚动条滑块", () => {
    expect(norm(colors["diffEditor.insertedTextBackground"])).toBe("#3fb95026");
    expect(norm(colors["diffEditor.removedTextBackground"])).toBe("#f8514926");
    expect(norm(colors["diffEditor.insertedLineBackground"])).toBe("#3fb95014");
    expect(norm(colors["diffEditor.removedLineBackground"])).toBe("#f8514914");
    expect(norm(colors["scrollbarSlider.background"])).toBe("#ffffff1a");
    expect(norm(colors["scrollbarSlider.hoverBackground"])).toBe("#ffffff2e");
    expect(norm(colors["scrollbarSlider.activeBackground"])).toBe("#ffffff3d");
  });

  it("所有颜色都是 Monaco 能用的十六进制", () => {
    for (const [key, value] of Object.entries(colors)) {
      expect(value, key).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i);
    }
  });

  it("不再出现旧的蓝紫色", () => {
    const all = Object.values(colors).join(" ").toLowerCase();
    for (const old of ["8b5cf6", "6366f1", "3b82f6"]) {
      expect(all, old).not.toContain(old);
    }
  });
});
