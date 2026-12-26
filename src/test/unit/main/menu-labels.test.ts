/**
 * 系统菜单的文字是中文；专有名词（主题名、MindCode、AI）保持原样。
 * 这里只读源码里 createMenu() 的文字，不启动 Electron：改文字时不能动到快捷键、角色和菜单事件。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = fs.readFileSync(path.resolve(process.cwd(), "src/main/index.ts"), "utf8");
const start = source.indexOf("function createMenu(): void {");
const end = source.indexOf("Menu.setApplicationMenu(", start);
const menu = source.slice(start, end);

const all = (re: RegExp): string[] => [...menu.matchAll(re)].map((m) => m[1]);

/** 主题的名字是专有名词，不翻译 */
const THEME_NAMES = [
  "MindCode Obsidian",
  "Dark+ (VS Code)",
  "Catppuccin Mocha",
  "Catppuccin Macchiato",
  "Catppuccin Frappé",
  "Catppuccin Latte",
  "Tokyo Night Storm",
  "Tokyo Night",
  "Kanagawa Wave",
  "Kanagawa Dragon",
  "Dracula",
  "One Dark Pro",
  "One Light",
  "Monokai",
  "GitHub Dark",
  "GitHub Light",
  "Nord",
  "Gruvbox Dark",
  "Solarized Dark",
  "Solarized Light",
  "Rosé Pine Dawn",
  "Rosé Pine",
  "Night Owl",
  "Material Ocean",
  "Ayu Dark",
  "Quiet Light",
  "Light+",
];
const PROPER_NOUNS = [...THEME_NAMES, "MindCode", "AI"];

function withoutProperNouns(label: string): string {
  return PROPER_NOUNS.reduce((text, noun) => text.split(noun).join(""), label);
}

describe("系统菜单", () => {
  it("找得到 createMenu()", () => {
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
  });

  it("菜单文字里除了专有名词没有英文单词", () => {
    const labels = all(/label: "([^"]+)"/g);
    expect(labels.length).toBeGreaterThan(60);
    const english = labels.filter((label) => /[A-Za-z]{2,}/.test(withoutProperNouns(label)));
    expect(english).toEqual([]);
  });

  it("顶层菜单依次是 文件、编辑、视图、转到、终端、帮助", () => {
    const top = all(/\n {6}label: "([^"]+)",\n {6}submenu:/g);
    expect(top).toEqual(["文件", "编辑", "视图", "转到", "终端", "帮助"]);
  });

  it("默认主题叫 MindCode Obsidian", () => {
    expect(menu).toContain('label: "MindCode Obsidian"');
    expect(menu).not.toContain("MindCode Dark");
  });

  it("“关于”里的版本号取自应用本身，不写死", () => {
    expect(menu).toContain("app.getVersion()");
    expect(menu).not.toMatch(/Version \d+\.\d+/);
    expect(menu).not.toMatch(/版本 \d+\.\d+/);
  });

  it("快捷键、角色与菜单事件和改文字之前一样", () => {
    expect(all(/accelerator: "([^"]+)"/g).sort()).toEqual([
      "Alt+F4",
      "CmdOrCtrl+-",
      "CmdOrCtrl+0",
      "CmdOrCtrl+=",
      "CmdOrCtrl+C",
      "CmdOrCtrl+F",
      "CmdOrCtrl+G",
      "CmdOrCtrl+H",
      "CmdOrCtrl+K CmdOrCtrl+O",
      "CmdOrCtrl+L",
      "CmdOrCtrl+N",
      "CmdOrCtrl+O",
      "CmdOrCtrl+P",
      "CmdOrCtrl+R",
      "CmdOrCtrl+S",
      "CmdOrCtrl+Shift+E",
      "CmdOrCtrl+Shift+F",
      "CmdOrCtrl+Shift+F",
      "CmdOrCtrl+Shift+G",
      "CmdOrCtrl+Shift+N",
      "CmdOrCtrl+Shift+P",
      "CmdOrCtrl+Shift+S",
      "CmdOrCtrl+Shift+W",
      "CmdOrCtrl+Shift+`",
      "CmdOrCtrl+V",
      "CmdOrCtrl+W",
      "CmdOrCtrl+X",
      "CmdOrCtrl+Y",
      "CmdOrCtrl+Z",
      "CmdOrCtrl+`",
      "F11",
      "F12",
    ]);
    expect(all(/role: "([^"]+)"/g).sort()).toEqual([
      "copy",
      "cut",
      "paste",
      "redo",
      "resetZoom",
      "togglefullscreen",
      "undo",
      "zoomIn",
      "zoomOut",
    ]);
    expect(all(/sendToRenderer\(mainWindow\?\.webContents, "([^"]+)"/g)).toHaveLength(48);
  });
});
