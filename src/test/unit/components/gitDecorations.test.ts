import { describe, it, expect } from "vitest";
import type { GitFileStatus } from "../../../shared/types/ipc";
import {
  NO_DECORATIONS,
  buildGitDecorations,
  normalizePath,
} from "../../../renderer/components/fileTree/gitDecorations";

const file = (path: string, status: string): GitFileStatus => ({ path, status, staged: false });

describe("normalizePath", () => {
  it("反斜杠转正斜杠，去掉末尾斜杠", () => {
    expect(normalizePath("C:\\a\\b\\")).toBe("C:/a/b");
    expect(normalizePath("/ws/src/")).toBe("/ws/src");
    expect(normalizePath("/ws/a.ts")).toBe("/ws/a.ts");
  });
});

describe("buildGitDecorations", () => {
  const decorations = buildGitDecorations(
    [
      file("src/a.ts", "modified"),
      file("src/new file.ts", "untracked"),
      file("docs/old.md -> docs/guide/new.md", "renamed"),
      file("gone.ts", "deleted"),
      file('"quoted name.ts"', "added"),
      file("x.ts", "conflicted"),
    ],
    "/ws",
  );

  it("每种状态对应一个字母和色调", () => {
    expect(decorations.files.get("/ws/src/a.ts")).toMatchObject({ letter: "M", tone: "modified" });
    expect(decorations.files.get("/ws/src/new file.ts")).toMatchObject({
      letter: "U",
      tone: "added",
    });
    expect(decorations.files.get("/ws/gone.ts")).toMatchObject({ letter: "D", tone: "deleted" });
    expect(decorations.files.get("/ws/x.ts")).toMatchObject({ letter: "C", tone: "conflict" });
  });

  it("重命名落在新路径上", () => {
    expect(decorations.files.get("/ws/docs/guide/new.md")).toMatchObject({
      letter: "R",
      tone: "modified",
    });
    expect(decorations.files.has("/ws/docs/old.md")).toBe(false);
  });

  it("带引号的路径去掉引号", () => {
    expect(decorations.files.get("/ws/quoted name.ts")).toMatchObject({ letter: "A" });
  });

  it("每个标记带中文说明", () => {
    expect(decorations.files.get("/ws/src/a.ts")?.title).toBe("已修改");
    expect(decorations.files.get("/ws/src/new file.ts")?.title).toBe("未跟踪");
  });

  it("含有改动的各级文件夹被标出，不含工作区根", () => {
    expect([...decorations.folders].sort()).toEqual(["/ws/docs", "/ws/docs/guide", "/ws/src"]);
  });

  it("Windows 风格的工作区根", () => {
    const win = buildGitDecorations([file("src/a.ts", "modified")], "C:\\proj\\ws");
    expect(win.files.has("C:/proj/ws/src/a.ts")).toBe(true);
    expect(win.folders.has("C:/proj/ws/src")).toBe(true);
  });

  it("没有改动时为空", () => {
    const empty = buildGitDecorations([], "/ws");
    expect(empty.files.size).toBe(0);
    expect(empty.folders.size).toBe(0);
    expect(NO_DECORATIONS.files.size).toBe(0);
  });

  it("认不出的状态按已修改处理，不抛错", () => {
    const odd = buildGitDecorations([file("a.ts", "something-new")], "/ws");
    expect(odd.files.get("/ws/a.ts")).toMatchObject({ letter: "M" });
  });
});
