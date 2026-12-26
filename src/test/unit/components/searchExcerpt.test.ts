/** 搜索结果的一行：侧栏很窄，要从命中的词附近开始显示 */
import { describe, expect, it } from "vitest";
import { excerpt } from "../../../renderer/components/searchExcerpt";

describe("excerpt", () => {
  it("命中靠后时从它前面几个字开始，用省略号表示前面还有", () => {
    const line = "export function DueBadge({ dueAt }: { dueAt: number }) {";
    const shown = excerpt(line, "dueAt");
    expect(shown.startsWith("…")).toBe(true);
    expect(shown.indexOf("dueAt")).toBeLessThanOrEqual(12);
    expect(line.endsWith(shown.slice(1))).toBe(true);
  });

  it("从一个词的开头截，不从中间断开", () => {
    expect(excerpt("const formatted = formatDue(value.dueAt);", "dueAt")).toBe("…value.dueAt);");
  });

  it("命中本来就在前面、或者没有命中时，原样显示", () => {
    expect(excerpt("dueAt?: number;", "dueAt")).toBe("dueAt?: number;");
    expect(excerpt("return {dueAt};", "dueAt")).toBe("return {dueAt};");
    expect(excerpt("没有这个词", "dueAt")).toBe("没有这个词");
  });

  it("区分大小写时从真正命中的那一处开始，不停在前面大小写不同的词上", () => {
    const line = "type DueAt = number; // 任务的截止时间，见 formatDue(dueAt)";
    expect(excerpt(line, "dueAt", true)).toMatch(/^….{0,12}dueAt\)$/);
    expect(excerpt(line, "dueAt", false).startsWith("type DueAt")).toBe(true);
  });

  it("不分大小写；很长的一行只留一段", () => {
    expect(excerpt(`${"x".repeat(60)} DUEAT`, "dueat")).toContain("DUEAT");
    expect(excerpt(`a ${"y".repeat(500)}`, "a").length).toBeLessThanOrEqual(160);
  });
});
