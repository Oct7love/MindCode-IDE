/**
 * 外边距 / 内边距的全局清零由 Tailwind 的 preflight 提供（在 @layer base 里）。
 * 不在层里的 `* { margin: 0; padding: 0 }` 会压过所有分层规则，包括 Tailwind 的 p-*、m-*、space-* 工具类，
 * 用这些类排版的组件（底部面板的“性能”页签）就会失去全部留白。
 */
import { describe, expect, it } from "vitest";
import { readText, reachableCss, topLevelBlocks } from "./css-helpers";

describe("全局重置", () => {
  it("没有不分层的通配规则清零 margin / padding", () => {
    const offenders: string[] = [];
    // index.html 里的内联样式和样式表一样不分层，一并检查
    const html = readText("src/renderer/index.html");
    const inline = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
    const sources: [string, string][] = [
      ...reachableCss().map((file): [string, string] => [file, readText(file)]),
      ...inline.map((css): [string, string] => ["src/renderer/index.html <style>", css]),
    ];
    for (const [file, css] of sources) {
      for (const block of topLevelBlocks(css)) {
        const universal = block.selector.split(",").some((s) => /^\*(::?[\w-]+)?$/.test(s.trim()));
        if (universal && /(^|[;\s])(margin|padding)\s*:/.test(block.body)) {
          offenders.push(`${file}: ${block.selector.replace(/\s+/g, " ")}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("Tailwind（含 preflight）仍然被引入", () => {
    expect(readText("src/renderer/styles/main.css")).toMatch(/@import\s+["']tailwindcss["']/);
  });
});
