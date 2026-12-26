import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { McIcons } from "../../../renderer/components/McIcons";
import {
  MODE_OPTIONS,
  contextIcon,
  toolIcon,
  toolLabel,
} from "../../../renderer/components/AIPanel/aiIcons";
import { ModelGlyph } from "../../../renderer/components/AIPanel/ModelGlyph";

describe("toolIcon / toolLabel", () => {
  it("已知工具各有图标和中文名", () => {
    const expected: [string, keyof typeof McIcons, string][] = [
      ["workspace_listDir", "Folder", "列出目录"],
      ["workspace_readFile", "File", "读取文件"],
      ["workspace_writeFile", "Pencil", "写入文件"],
      ["workspace_search", "Search", "搜索"],
      ["editor_getActiveFile", "File", "当前文件"],
      ["terminal_execute", "Terminal", "终端"],
      ["git_status", "GitBranch", "Git 状态"],
      ["git_diff", "Diff", "Git 差异"],
    ];
    for (const [name, icon, label] of expected) {
      expect(toolIcon(name), name).toBe(McIcons[icon]);
      expect(toolLabel(name), name).toBe(label);
    }
  });

  it("未知工具用默认图标，名称把下划线换成空格原样显示", () => {
    expect(toolIcon("my_custom_tool")).toBe(McIcons.Sparkle);
    expect(toolLabel("my_custom_tool")).toBe("my custom tool");
  });
});

describe("contextIcon", () => {
  it("每种上下文类型各有图标，未知类型用文件图标", () => {
    const expected: [string, keyof typeof McIcons][] = [
      ["file", "File"],
      ["selection", "TextSelect"],
      ["folder", "Folder"],
      ["symbol", "Braces"],
      ["error", "Warning"],
      ["terminal", "Terminal"],
      ["diff", "Diff"],
      ["codebase", "Search"],
      ["web", "Globe"],
      ["docs", "Book"],
      ["git", "GitBranch"],
    ];
    for (const [type, icon] of expected) expect(contextIcon(type), type).toBe(McIcons[icon]);
    expect(contextIcon("something-else")).toBe(McIcons.File);
  });
});

describe("MODE_OPTIONS", () => {
  it("四种模式，顺序与名称固定，各带图标，没有快捷键字段", () => {
    expect(MODE_OPTIONS.map((o) => [o.mode, o.label])).toEqual([
      ["agent", "Agent"],
      ["plan", "Plan"],
      ["debug", "Debug"],
      ["chat", "Ask"],
    ]);
    expect(MODE_OPTIONS.map((o) => o.Icon)).toEqual([
      McIcons.Infinity,
      McIcons.ListChecks,
      McIcons.Bug,
      McIcons.Message,
    ]);
    for (const option of MODE_OPTIONS) expect(option).not.toHaveProperty("shortcut");
  });
});

describe("ModelGlyph", () => {
  it("两个模型家族是两种不同的几何图形，都不带文字", () => {
    const claude = render(<ModelGlyph family="claude" />).container.querySelector("svg");
    const gpt = render(<ModelGlyph family="gpt" />).container.querySelector("svg");
    expect(claude?.getAttribute("data-family")).toBe("claude");
    expect(gpt?.getAttribute("data-family")).toBe("gpt");
    expect(claude?.getAttribute("aria-hidden")).toBe("true");
    expect(claude?.innerHTML).not.toBe(gpt?.innerHTML);
    expect(claude?.textContent).toBe("");
  });

  it("尺寸可调", () => {
    const svg = render(<ModelGlyph family="gpt" size={12} />).container.querySelector("svg");
    expect(svg?.getAttribute("width")).toBe("12");
    expect(svg?.getAttribute("height")).toBe("12");
  });
});
