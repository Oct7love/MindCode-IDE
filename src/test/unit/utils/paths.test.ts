/** 路径：显示用的拆分，以及模型给的路径按工作区根解析 */
import { describe, expect, it } from "vitest";
import { resolveWorkspacePath, splitPath } from "../../../renderer/utils/paths";

describe("splitPath", () => {
  it("文件名和相对工作区的目录；不在工作区里给完整目录", () => {
    expect(splitPath("/ws/src/a.ts", "/ws")).toEqual({ name: "a.ts", dir: "src" });
    expect(splitPath("/ws/a.ts", "/ws")).toEqual({ name: "a.ts", dir: "" });
    expect(splitPath("/other/a.ts", "/ws")).toEqual({ name: "a.ts", dir: "/other" });
  });

  it("Windows 路径按反斜杠拆；以 / 开头的路径里反斜杠是文件名的一部分", () => {
    expect(splitPath("C:\\ws\\src\\a.ts", "C:\\ws")).toEqual({ name: "a.ts", dir: "src" });
    expect(splitPath("/ws/src/a\\b.ts", "/ws")).toEqual({ name: "a\\b.ts", dir: "src" });
  });
});

describe("resolveWorkspacePath", () => {
  it("相对路径接在工作区根后面，绝对路径（含盘符）不动，空的就是工作区根", () => {
    expect(resolveWorkspacePath("src/a.ts", "/ws")).toBe("/ws/src/a.ts");
    expect(resolveWorkspacePath("src\\a.ts", "/ws")).toBe("/ws/src/a.ts");
    expect(resolveWorkspacePath("/etc/x", "/ws")).toBe("/etc/x");
    expect(resolveWorkspacePath("C:\\x", "/ws")).toBe("C:\\x");
    expect(resolveWorkspacePath("", "/ws")).toBe("/ws");
    expect(resolveWorkspacePath("a.ts", null)).toBe("a.ts");
  });
});
