/**
 * 棘轮：这两个数字只许下降。第五阶段收尾时图标字形归零，
 * !important 收敛到 3 条（全部有明确注释说明为什么需要）。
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
  it("!important 不超过基线，且每一处所在规则上方都有注释说明原因", () => {
    let total = 0;
    const uncommented: string[] = [];
    for (const file of reachableCss()) {
      const raw = readText(file);
      const count = (stripComments(raw).match(/!important/g) ?? []).length;
      if (count === 0) continue;
      total += count;
      const lines = raw.split("\n");
      lines.forEach((line, idx) => {
        if (!stripComments(line).includes("!important")) return;
        // 往回最多找 8 行（跨过选择器与紧邻的上一条声明），必须能看到解释注释
        const windowText = lines.slice(Math.max(0, idx - 8), idx + 1).join("\n");
        if (!/\/\*[\s\S]*?\*\//.test(windowText)) {
          uncommented.push(`${file}:${idx + 1}`);
        }
      });
    }
    expect(total).toBeLessThanOrEqual(IMPORTANT_BASELINE);
    expect(uncommented).toEqual([]);
  });

  it("编辑器样式表不再强压 Monaco 的配色：只剩撑满宽度那一条 !important，没有颜色字面量", () => {
    const css = stripComments(readText("src/renderer/styles/editor.css"));
    expect((css.match(/!important/g) ?? []).length).toBeLessThanOrEqual(1);
    expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? []).toEqual([]);
  });

  it("可达源文件里充当图标的字形清零", () => {
    const offenders: string[] = [];
    let total = 0;
    for (const file of reachableFiles()) {
      if (!/\.(tsx?|css)$/.test(file)) continue;
      const raw = readText(file);
      const text = file.endsWith(".css") ? stripComments(raw) : stripCodeComments(raw);
      const glyphs = iconGlyphs(text);
      if (glyphs.length > 0) {
        total += glyphs.length;
        offenders.push(`${file}: ${[...new Set(glyphs)].join("")}`);
      }
    }
    expect(offenders).toEqual([]);
    expect(total).toBeLessThanOrEqual(ICON_GLYPH_BASELINE);
  });
});
