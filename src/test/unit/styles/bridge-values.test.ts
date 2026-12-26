/**
 * legacy-bridge.css 里几处取值的回归测试（来自第一阶段的独立审查）。
 */
import { describe, it, expect } from "vitest";
import { norm, readText, rootVars } from "./css-helpers";

const bridge = rootVars(readText("src/renderer/styles/legacy-bridge.css"));

describe("legacy-bridge.css 的取值", () => {
  it("键盘焦点环看得见：带一圈 1px 的焦点色实线，而不只是 9% 透明度的光晕", () => {
    for (const name of ["--shadow-focus", "--shadow-focus-ring", "--cursor-focus-ring"]) {
      expect(bridge[name], name).toContain("0 0 0 1px var(--mc-border-focus)");
      expect(bridge[name], name).toContain("var(--mc-focus-ring)");
    }
  });

  it("被取消的发光仍是合法的阴影值，能和别的阴影写在同一个列表里", () => {
    for (const name of ["--shadow-glow-ai", "--shadow-glow-ai-intense", "--cursor-glow-ai"]) {
      expect(norm(bridge[name]), name).toBe("00#0000");
    }
  });

  it("右键菜单的层级与改造前实际生效的值一致", () => {
    expect(bridge["--z-contextmenu"]).toBe("1000");
  });
});
