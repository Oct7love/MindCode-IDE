/**
 * 棘轮：这两个数字只许下降。每个阶段结束时把基线调低到当时的实测值，
 * 图标字形在第五阶段结束时应为 0。
 */
import { describe, it, expect } from "vitest";
import { iconGlyphs, readText, reachableCss, reachableFiles, stripComments } from "./css-helpers";

/** 可达 CSS 里 !important 的总数（tokens.css 减少动态效果 2 条 + editor.css 撑满宽度 1 条） */
const IMPORTANT_BASELINE = 3;
/** 可达源文件里充当图标的 Emoji / 符号字形总数 */
const ICON_GLYPH_BASELINE = 0;

function stripCodeComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

describe("棘轮", () => {
  it("!important 不超过基线", () => {
    let total = 0;
    for (const file of reachableCss()) {
      total += (stripComments(readText(file)).match(/!important/g) ?? []).length;
    }
    expect(total).toBeLessThanOrEqual(IMPORTANT_BASELINE);
  });

  it("编辑器样式表不再强压 Monaco 的配色：只剩撑满宽度那一条 !important，没有颜色字面量", () => {
    const css = stripComments(readText("src/renderer/styles/editor.css"));
    expect((css.match(/!important/g) ?? []).length).toBeLessThanOrEqual(1);
    expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? []).toEqual([]);
  });

  it("图标字形不超过基线", () => {
    let total = 0;
    for (const file of reachableFiles()) {
      if (!/\.(tsx?|css)$/.test(file)) continue;
      const raw = readText(file);
      const text = file.endsWith(".css") ? stripComments(raw) : stripCodeComments(raw);
      total += iconGlyphs(text).length;
    }
    expect(total).toBeLessThanOrEqual(ICON_GLYPH_BASELINE);
  });
});
