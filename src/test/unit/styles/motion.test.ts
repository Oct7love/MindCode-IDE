import { describe, expect, it } from "vitest";
import { norm, readText, reachableCss, stripComments } from "./css-helpers";

describe("动效", () => {
  it("减少动态效果时，无限循环的动画只播一次（否则 0.01ms 一轮会变成高频闪烁）", () => {
    const css = norm(stripComments(readText("src/renderer/styles/tokens.css")));
    const block = css.slice(css.indexOf("prefers-reduced-motion:reduce"));
    expect(block).toContain("animation-iteration-count:1!important");
  });

  it("applyTheme 加的过渡类有对应的样式", () => {
    const css = reachableCss().map((file) => stripComments(readText(file)));
    expect(css.some((text) => text.includes(".theme-transitioning"))).toBe(true);
  });
});
