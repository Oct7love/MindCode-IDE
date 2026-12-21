/**
 * 棘轮：这两个数字只许下降。每个阶段结束时把基线调低到当时的实测值，
 * 图标字形在第五阶段结束时应为 0。
 */
import { describe, it, expect } from "vitest";
import { readText, reachableCss, reachableFiles, stripComments } from "./css-helpers";

/** 可达 CSS 里 !important 的总数 */
const IMPORTANT_BASELINE = 624;
/** 可达源文件里充当图标的 Emoji / 符号字形总数 */
const ICON_GLYPH_BASELINE = 260;

/** Emoji、杂项符号、装饰符号、技术符号、几何图形、箭头补充，以及 ∞ */
const GLYPH_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2B00}-\u{2BFF}\u{221E}]/gu;
/** 键帽符号是规格要求的写法，不算图标字形 */
const KEYCAPS = new Set(["⌘", "⌥", "⌃", "⌫", "⏎"]);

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

  it("图标字形不超过基线", () => {
    let total = 0;
    for (const file of reachableFiles()) {
      if (!/\.(tsx?|css)$/.test(file)) continue;
      const raw = readText(file);
      const text = file.endsWith(".css") ? stripComments(raw) : stripCodeComments(raw);
      total += (text.match(GLYPH_RE) ?? []).filter((ch) => !KEYCAPS.has(ch)).length;
    }
    expect(total).toBeLessThanOrEqual(ICON_GLYPH_BASELINE);
  });
});
