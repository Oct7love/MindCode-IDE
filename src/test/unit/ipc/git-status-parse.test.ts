import { describe, it, expect } from "vitest";
import { parseGitStatus, unquoteGitPath } from "../../../main/ipc/git-status";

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

  it("重命名：path 是新路径，旧路径另存；冲突", () => {
    expect(parseGitStatus("R  old.ts -> src/new name.ts\nUU both.ts\n")).toEqual([
      { path: "src/new name.ts", originalPath: "old.ts", status: "renamed", staged: true },
      { path: "both.ts", status: "conflicted", staged: true },
    ]);
  });

  it("两边都改过（AA / DD）也算冲突，不算新增或删除", () => {
    expect(parseGitStatus("AA a.ts\nDD b.ts\n").map((f) => f.status)).toEqual([
      "conflicted",
      "conflicted",
    ]);
  });

  it("git 给非 ASCII 或含特殊字符的路径加引号并转义，这里还原成真实路径", () => {
    // 真实输出（core.quotePath 默认开启时）：中文.md 被写成八进制转义
    const stdout =
      '?? "docs/\\344\\270\\255\\346\\226\\207.md"\n' +
      ' M "with \\"quote\\".ts"\n' +
      'R  "\\346\\227\\247.ts" -> "\\346\\226\\260.ts"\n';
    expect(parseGitStatus(stdout)).toEqual([
      { path: "docs/中文.md", status: "untracked", staged: false },
      { path: 'with "quote".ts', status: "modified", staged: false },
      { path: "新.ts", originalPath: "旧.ts", status: "renamed", staged: true },
    ]);
  });

  it("工作区是仓库的子目录：路径换算成相对工作区，工作区之外的改动不列出", () => {
    // git status 的路径永远相对仓库根；prefix 来自 git rev-parse --show-prefix
    const stdout =
      " M packages/app/src/a.ts\n?? packages/app/new.ts\n M packages/other/b.ts\n M README.md\n";
    expect(parseGitStatus(stdout, "packages/app/")).toEqual([
      { path: "src/a.ts", status: "modified", staged: false },
      { path: "new.ts", status: "untracked", staged: false },
    ]);
  });

  it("工作区内部的重命名：新旧路径都相对工作区", () => {
    expect(
      parseGitStatus("R  packages/app/old.ts -> packages/app/lib/new.ts\n", "packages/app/"),
    ).toEqual([{ path: "lib/new.ts", originalPath: "old.ts", status: "renamed", staged: true }]);
  });

  it("从别处移进工作区的重命名：新路径在工作区里就列出", () => {
    expect(
      parseGitStatus("R  packages/other/x.ts -> packages/app/x.ts\n", "packages/app/"),
    ).toEqual([
      { path: "x.ts", originalPath: "packages/other/x.ts", status: "renamed", staged: true },
    ]);
  });

  it("空输出", () => {
    expect(parseGitStatus("")).toEqual([]);
    expect(parseGitStatus("\n")).toEqual([]);
  });
});

describe("unquoteGitPath", () => {
  it("没有引号的路径原样返回（含空格）", () => {
    expect(unquoteGitPath("src/my file.ts")).toBe("src/my file.ts");
  });

  it("八进制转义按 UTF-8 还原", () => {
    expect(unquoteGitPath('"\\344\\270\\255\\346\\226\\207.md"')).toBe("中文.md");
  });

  it("常见的反斜杠转义", () => {
    expect(unquoteGitPath('"a\\tb\\\\c\\"d"')).toBe('a\tb\\c"d');
  });
});

it("同时保留暂存和工作树修改状态", () => {
  expect(parseGitStatus("AM a.txt\nMM b.ts\n")).toEqual([
    { path: "a.txt", status: "added", staged: true, unstagedStatus: "modified" },
    { path: "b.ts", status: "modified", staged: true, unstagedStatus: "modified" },
  ]);
});
