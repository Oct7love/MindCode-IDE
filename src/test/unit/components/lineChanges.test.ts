import { describe, expect, it } from "vitest";
import { countLineChanges } from "../../../renderer/components/AIPanel/lineChanges";

describe("countLineChanges", () => {
  it("内容相同没有改动", () => {
    expect(countLineChanges("a\nb\nc", "a\nb\nc")).toEqual({ added: 0, removed: 0 });
  });

  it("改一行、加一行：新增 2 行，删除 1 行", () => {
    expect(countLineChanges("a\nb\nc", "a\nx\nc\nd")).toEqual({ added: 2, removed: 1 });
  });

  it("新文件：全部是新增", () => {
    expect(countLineChanges("", "a\nb\nc")).toEqual({ added: 3, removed: 0 });
  });

  it("清空文件：全部是删除", () => {
    expect(countLineChanges("a\nb", "")).toEqual({ added: 0, removed: 2 });
  });

  it("只差末尾换行不算改动", () => {
    expect(countLineChanges("a\nb\n", "a\nb")).toEqual({ added: 0, removed: 0 });
  });

  it("移动一行算一删一增", () => {
    expect(countLineChanges("a\nb\nc", "b\nc\na")).toEqual({ added: 1, removed: 1 });
  });

  it("特别长的文件也能很快给出结果（退回估算）", () => {
    const before = Array.from({ length: 6000 }, (_, i) => `line ${i}`).join("\n");
    const after = before + "\nextra one\nextra two";
    const started = Date.now();
    expect(countLineChanges(before, after)).toEqual({ added: 2, removed: 0 });
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
