import { describe, it, expect } from "vitest";
import { WINDOW_BACKGROUND, titleBarOptions } from "../../../main/window-options";
import { norm, readText, rootVars } from "../styles/css-helpers";

describe("titleBarOptions", () => {
  it("macOS：隐藏标题栏，红绿灯放在 36px 标题栏的垂直中线上", () => {
    expect(titleBarOptions("darwin")).toEqual({
      frame: false,
      titleBarStyle: "hidden",
      backgroundColor: "#0B0C0E",
      trafficLightPosition: { x: 12, y: 11 },
    });
  });

  it("Windows 与 Linux：无边框，不带红绿灯位置", () => {
    const expected = { frame: false, titleBarStyle: "hidden", backgroundColor: "#0B0C0E" };
    expect(titleBarOptions("win32")).toEqual(expected);
    expect(titleBarOptions("linux")).toEqual(expected);
  });

  it("窗口底色等于 --mc-bg-app，避免启动时闪色", () => {
    const tokens = rootVars(readText("src/renderer/styles/tokens.css"));
    expect(norm(WINDOW_BACKGROUND)).toBe(norm(tokens["--mc-bg-app"]));
  });
});
