/** 逐行差异：给 AI 面板、行内编辑和多文件重构共用 */
import { describe, expect, it } from "vitest";
import { diffLines, foldUnchanged, type DiffLine } from "../../../renderer/utils/lineDiff";

const numbered = (count: number, prefix = "line"): string[] =>
  Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);
const signs = (lines: DiffLine[]): string =>
  lines.map((l) => ({ unchanged: " ", added: "+", removed: "-" })[l.type]).join("");
const changed = (lines: DiffLine[]): string[] =>
  lines.filter((l) => l.type !== "unchanged").map((l) => l.text);

describe("diffLines", () => {
  it("改一行：先删后增，行号各按自己那一侧", () => {
    expect(diffLines("a\nb\nc\n", "a\nB\nc\n")).toEqual([
      { type: "unchanged", text: "a", oldLine: 1, newLine: 1 },
      { type: "removed", text: "b", oldLine: 2 },
      { type: "added", text: "B", newLine: 2 },
      { type: "unchanged", text: "c", oldLine: 3, newLine: 3 },
    ]);
  });

  it("连续改几行时，删除的排在一起、新增的排在一起，不交错", () => {
    expect(signs(diffLines("x\na\nb\nc\ny", "x\n1\n2\n3\ny"))).toBe(" ---+++ ");
  });

  it("内容相同没有增删；只差末尾换行或换行符种类（CRLF / LF）也不算改动", () => {
    expect(signs(diffLines("a\nb", "a\nb"))).toBe("  ");
    expect(signs(diffLines("a\nb\n", "a\nb"))).toBe("  ");
    expect(signs(diffLines("a\r\nb\r\n", "a\nb\n"))).toBe("  ");
  });

  it("新文件全是新增，清空文件全是删除，两边都空没有行", () => {
    expect(signs(diffLines("", "a\nb\nc\n"))).toBe("+++");
    expect(signs(diffLines("a\nb", ""))).toBe("--");
    expect(diffLines("", "")).toEqual([]);
  });

  it("到处都是 } 和空行的文件，只标出真正新增的那一段", () => {
    const fn = (name: string): string[] => [`function ${name}() {`, "  return 1;", "}", ""];
    const before = [...fn("a"), ...fn("c")].join("\n");
    const after = [...fn("a"), ...fn("b"), ...fn("c")].join("\n");
    expect(changed(diffLines(before, after))).toEqual(fn("b"));
  });

  it("把差异依次应用到旧内容，得到的正是新内容", () => {
    const before = [..."abcabba"].join("\n");
    const after = [..."cbabac"].join("\n");
    const lines = diffLines(before, after);
    const side = (skip: string): string =>
      lines
        .filter((l) => l.type !== skip)
        .map((l) => l.text)
        .join("\n");
    expect(side("added")).toBe(before);
    expect(side("removed")).toBe(after);
    expect(changed(lines)).toHaveLength(5);
  });

  it("两万行只改一行、五千行全部不同，都不会卡住", () => {
    const big = numbered(20000);
    const edited = [...big];
    edited[12000] = "changed";
    let started = performance.now();
    expect(changed(diffLines(big.join("\n"), edited.join("\n")))).toEqual([
      "line 12001",
      "changed",
    ]);
    expect(performance.now() - started).toBeLessThan(500);

    started = performance.now();
    const rows = diffLines(numbered(5000, "old").join("\n"), numbered(5000, "new").join("\n"));
    expect(rows).toHaveLength(10000);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe("foldUnchanged", () => {
  const lines = (count: number, edits: number[]): DiffLine[] => {
    const before = numbered(count);
    const after = before.map((l, i) => (edits.includes(i + 1) ? `${l} edited` : l));
    return diffLines(before.join("\n"), after.join("\n"));
  };
  const shape = (rows: ReturnType<typeof foldUnchanged>): string[] =>
    rows.map((r) => (r.type === "fold" ? `fold ${r.lines.length}` : r.type));

  it("改动前后各留 3 行，其余收起", () => {
    expect(shape(foldUnchanged(lines(40, [20])))).toEqual([
      "fold 16",
      ...["unchanged", "unchanged", "unchanged", "removed", "added"],
      ...["unchanged", "unchanged", "unchanged"],
      "fold 17",
    ]);
  });

  it("只会藏起不到 4 行时不收：折叠行本身就要占一行多", () => {
    const folds = (gap: number): string[] =>
      shape(foldUnchanged(lines(gap + 2, [1, gap + 2]))).filter((s) => s.startsWith("fold"));
    expect(folds(9)).toEqual([]);
    expect(folds(10)).toEqual(["fold 4"]);
  });

  it("没有任何改动时收成一行", () => {
    expect(shape(foldUnchanged(lines(30, [])))).toEqual(["fold 30"]);
    expect(foldUnchanged([])).toEqual([]);
  });
});
