import { describe, it, expect } from "vitest";
import {
  LAYOUT,
  maxDragWidth,
  resolveLayout,
  type LayoutIntent,
} from "../../../renderer/hooks/panelLayout";

function intent(overrides: Partial<LayoutIntent> = {}): LayoutIntent {
  return {
    windowWidth: 1440,
    explorerOpen: true,
    aiOpen: true,
    explorerWidth: LAYOUT.explorer.default,
    aiWidth: LAYOUT.ai.default,
    lastOpened: null,
    ...overrides,
  };
}

describe("resolveLayout", () => {
  it("规格里的默认值", () => {
    expect(LAYOUT).toEqual({
      activityBar: 44,
      editorMin: 480,
      explorer: { default: 228, min: 180, max: 360 },
      ai: { default: 368, min: 320, max: 520 },
    });
  });

  it.each([
    [1920, 1280],
    [1440, 800],
    [1280, 640],
  ])("窗口宽 %i：两侧都显示，编辑器宽 %i", (windowWidth, editorWidth) => {
    expect(resolveLayout(intent({ windowWidth }))).toEqual({
      explorerVisible: true,
      aiVisible: true,
      explorerWidth: 228,
      aiWidth: 368,
      editorWidth,
    });
  });

  it("放不下两侧时先让出资源管理器", () => {
    expect(resolveLayout(intent({ windowWidth: 1003 }))).toEqual({
      explorerVisible: false,
      aiVisible: true,
      explorerWidth: 228,
      aiWidth: 368,
      editorWidth: 591,
    });
  });
  it("1024px 压缩两侧，800px 和 900px 默认让出整个编辑区", () => {
    expect(resolveLayout(intent({ windowWidth: 1024 }))).toMatchObject({
      explorerWidth: 180,
      aiWidth: 320,
      editorWidth: 480,
    });
    for (const windowWidth of [800, 900]) {
      expect(resolveLayout(intent({ windowWidth }))).toMatchObject({
        explorerVisible: false,
        aiVisible: false,
        editorWidth: windowWidth - 44,
      });
      expect(resolveLayout(intent({ windowWidth, lastOpened: "ai" }))).toMatchObject({
        aiVisible: true,
        editorWidth: windowWidth - 44,
      });
    }
  });

  it("用户刚主动打开的一侧优先，另一侧让出", () => {
    expect(resolveLayout(intent({ windowWidth: 800, lastOpened: "explorer" }))).toMatchObject({
      explorerVisible: true,
      aiVisible: false,
      explorerWidth: 228,
      editorWidth: 528,
    });
  });

  it("窗口变宽后，被让出的一侧回来", () => {
    const narrow = intent({ windowWidth: 800, lastOpened: "explorer" });
    expect(resolveLayout(narrow).aiVisible).toBe(false);
    expect(resolveLayout({ ...narrow, windowWidth: 1440 })).toMatchObject({
      explorerVisible: true,
      aiVisible: true,
    });
  });

  it("用户手动关掉的一侧不会自己回来", () => {
    const closed = intent({ aiOpen: false });
    for (const windowWidth of [1440, 800, 1440, 1920]) {
      const result = resolveLayout({ ...closed, windowWidth });
      expect(result.aiVisible).toBe(false);
      expect(result.explorerVisible).toBe(windowWidth > 900);
    }
  });

  it("两侧都关着时编辑器占满", () => {
    expect(
      resolveLayout(intent({ windowWidth: 1000, explorerOpen: false, aiOpen: false })),
    ).toMatchObject({ explorerVisible: false, aiVisible: false, editorWidth: 956 });
  });

  it("设定宽度被夹到规格范围内", () => {
    expect(resolveLayout(intent({ windowWidth: 1920, explorerWidth: 50 })).explorerWidth).toBe(180);
    expect(resolveLayout(intent({ windowWidth: 1920, explorerWidth: 999 })).explorerWidth).toBe(
      360,
    );
    expect(resolveLayout(intent({ windowWidth: 1920, aiWidth: 100 })).aiWidth).toBe(320);
    expect(resolveLayout(intent({ windowWidth: 1920, aiWidth: 999 })).aiWidth).toBe(520);
  });

  it("窗口宽度不小于 800 时，编辑器永远不低于 480，且结果只取决于入参", () => {
    const sides = [null, "explorer", "ai"] as const;
    for (let windowWidth = 800; windowWidth <= 2000; windowWidth += 7) {
      for (const explorerOpen of [true, false]) {
        for (const aiOpen of [true, false]) {
          for (const lastOpened of sides) {
            for (const [explorerWidth, aiWidth] of [
              [228, 368],
              [360, 520],
              [180, 320],
            ]) {
              const input = intent({
                windowWidth,
                explorerOpen,
                aiOpen,
                lastOpened,
                explorerWidth,
                aiWidth,
              });
              const result = resolveLayout(input);
              expect(result.editorWidth, JSON.stringify(input)).toBeGreaterThanOrEqual(480);
              expect(resolveLayout({ ...input })).toEqual(result);
              const used =
                (result.explorerVisible ? result.explorerWidth : 0) +
                (windowWidth > 900 && result.aiVisible ? result.aiWidth : 0);
              expect(result.editorWidth).toBe(windowWidth - 44 - used);
            }
          }
        }
      }
    }
  });

  it("分界点两侧的结果各自稳定，不依赖先后顺序", () => {
    const a = resolveLayout(intent({ windowWidth: 1023 }));
    const b = resolveLayout(intent({ windowWidth: 1024 }));
    expect(a.explorerVisible).toBe(false);
    expect(b.explorerVisible).toBe(true);
    expect(resolveLayout(intent({ windowWidth: 1023 }))).toEqual(a);
    expect(resolveLayout(intent({ windowWidth: 1024 }))).toEqual(b);
  });
});

describe("maxDragWidth", () => {
  it("拖拽资源管理器时为 AI 面板和编辑器留出位置", () => {
    expect(maxDragWidth("explorer", intent({ windowWidth: 1280 }))).toBe(360);
    expect(maxDragWidth("explorer", intent({ windowWidth: 1024 }))).toBe(180);
  });

  it("拖拽 AI 面板时为资源管理器和编辑器留出位置", () => {
    expect(maxDragWidth("ai", intent({ windowWidth: 1024 }))).toBe(320);
    expect(maxDragWidth("ai", intent({ windowWidth: 1920 }))).toBe(520);
  });

  it("另一侧不可见时只为编辑器留位置，且不小于该侧最小宽度", () => {
    expect(maxDragWidth("ai", intent({ windowWidth: 800, explorerOpen: false }))).toBe(520);
    expect(maxDragWidth("explorer", intent({ windowWidth: 800, aiOpen: false }))).toBe(276);
    expect(maxDragWidth("ai", intent({ windowWidth: 700, explorerOpen: false }))).toBe(520);
  });
});
