import { describe, it, expect } from "vitest";
import { parseGitStatus } from "../../../main/ipc/git-status";

describe("parseGitStatus", () => {
  it("第一行以空格开头（未暂存的修改）时路径不被截掉首字符", () => {
    expect(parseGitStatus(" M src/a.ts\n?? b.ts\n")).toEqual([
      { path: "src/a.ts", status: "modified", staged: false },
      { path: "b.ts", status: "untracked", staged: false },
    ]);
  });

  it("暂存区一栏有标记时 staged 为真", () => {
    expect(parseGitStatus("M  a.ts\nA  new.ts\nD  gone.ts\n")).toEqual([
      { path: "a.ts", status: "modified", staged: true },
      { path: "new.ts", status: "added", staged: true },
      { path: "gone.ts", status: "deleted", staged: true },
    ]);
  });

  it("重命名与冲突", () => {
    expect(parseGitStatus("R  old.ts -> new.ts\nUU both.ts\n")).toEqual([
      { path: "old.ts -> new.ts", status: "renamed", staged: true },
      { path: "both.ts", status: "conflicted", staged: true },
    ]);
  });

  it("空输出", () => {
    expect(parseGitStatus("")).toEqual([]);
    expect(parseGitStatus("\n")).toEqual([]);
  });
});
