/**
 * 聊天里的表格：面板很窄（最小 320px），单元格必须能换行。
 * 给 td 加 white-space: nowrap 会让“方案 / 优点 / 缺点”这类每格一句话的表格只能横向拖着看。
 */
import { describe, expect, it } from "vitest";
import { norm, readText, stripComments, topLevelBlocks } from "./css-helpers";

const blocks = topLevelBlocks(stripComments(readText("src/renderer/styles/markdown.css")));
const declarationsFor = (selector: string): string =>
  blocks
    .filter((b) =>
      b.selector
        .split(",")
        .map((s) => s.trim())
        .includes(selector),
    )
    .map((b) => norm(b.body))
    .join(";");

describe("Markdown 表格", () => {
  it("单元格可以换行，并且有最小宽度（不会被挤成一个字一行）", () => {
    const td = declarationsFor(".md-table td");
    expect(td).not.toContain("white-space:nowrap");
    expect(td).toMatch(/min-width:\d+px/);
  });

  it("单元格里的行内代码不从中间断开", () => {
    expect(declarationsFor(".md-table .inline-code")).toContain("white-space:nowrap");
  });

  it("表头不换行；太宽时仍然在自己的框里横向滚动", () => {
    expect(declarationsFor(".md-table th")).toContain("white-space:nowrap");
    expect(declarationsFor(".md-table-wrapper")).toContain("overflow-x:auto");
  });
});
