import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { McIcons } from "../../../renderer/components/McIcons";

const EXPECTED = [
  "Files",
  "Search",
  "SourceControl",
  "Debug",
  "Extensions",
  "Settings",
  "Menu",
  "PanelLeft",
  "PanelBottom",
  "PanelRight",
  "WindowMinimize",
  "WindowMaximize",
  "WindowRestore",
  "WindowClose",
  "Plus",
  "Close",
  "History",
  "More",
  "ChevronDown",
  "ChevronRight",
  "Terminal",
  "Warning",
  "ErrorCircle",
  "Check",
  "Refresh",
  "FilePlus",
  "FolderPlus",
  "CollapseAll",
  "Sparkle",
  "GitBranch",
  "Dot",
];

/** AI 面板用到的图标（第四阶段新增） */
const AI_ICONS = [
  "At",
  "Image",
  "ArrowUp",
  "ArrowDown",
  "Stop",
  "Copy",
  "Pencil",
  "Globe",
  "Book",
  "Braces",
  "TextSelect",
  "Diff",
  "Undo",
  "Infinity",
  "ListChecks",
  "Bug",
  "Message",
  "Brain",
];

/** 调试工具行用到的图标（第五阶段新增）；停止沿用 Stop */
const DEBUG_ICONS = ["Play", "Pause", "StepOver", "StepInto", "StepOut", "Restart"];

describe("McIcons", () => {
  it("包含外壳需要的全部图标", () => {
    expect(Object.keys(McIcons)).toEqual(expect.arrayContaining(EXPECTED));
  });

  it("包含 AI 面板需要的全部图标", () => {
    expect(Object.keys(McIcons)).toEqual(expect.arrayContaining(AI_ICONS));
  });

  it("包含调试工具行需要的全部图标", () => {
    expect(Object.keys(McIcons)).toEqual(expect.arrayContaining(DEBUG_ICONS));
  });

  for (const [name, Icon] of Object.entries(McIcons)) {
    const isWindowGlyph = name.startsWith("Window");

    it(`${name}：单个 svg，线性、跟随文字颜色`, () => {
      const { container } = render(<Icon />);
      const svgs = container.querySelectorAll("svg");
      expect(svgs).toHaveLength(1);
      const svg = svgs[0];
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("stroke")).toBe("currentColor");
      expect(svg.getAttribute("fill")).toBe("none");
      expect(svg.getAttribute("stroke-width")).toBe(isWindowGlyph ? "1" : "1.55");
      expect(svg.getAttribute("width")).toBe(isWindowGlyph ? "10" : "18");
      expect(svg.getAttribute("height")).toBe(isWindowGlyph ? "10" : "18");
    });

    it(`${name}：size 与 className 生效`, () => {
      const { container } = render(<Icon size={24} className="x" />);
      const svg = container.querySelector("svg") as SVGSVGElement;
      expect(svg.getAttribute("width")).toBe("24");
      expect(svg.getAttribute("height")).toBe("24");
      expect(svg.classList.contains("x")).toBe(true);
    });
  }
});
