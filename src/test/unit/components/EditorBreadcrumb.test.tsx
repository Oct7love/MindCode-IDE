import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { EditorBreadcrumb } from "../../../renderer/components/EditorBreadcrumb";
import { breadcrumbSegments } from "../../../renderer/utils/breadcrumb";

describe("breadcrumbSegments", () => {
  it("工作区内的文件：返回相对路径的各段", () => {
    expect(breadcrumbSegments("/ws/src/utils/greet.ts", "/ws")).toEqual([
      "src",
      "utils",
      "greet.ts",
    ]);
    expect(breadcrumbSegments("/ws/a.ts", "/ws")).toEqual(["a.ts"]);
  });

  it("Windows 路径", () => {
    expect(breadcrumbSegments("C:\\ws\\src\\a.ts", "C:\\ws")).toEqual(["src", "a.ts"]);
  });

  it("工作区外的文件或没有工作区：只返回文件名", () => {
    expect(breadcrumbSegments("/other/x.ts", "/ws")).toEqual(["x.ts"]);
    expect(breadcrumbSegments("/ws/a.ts", null)).toEqual(["a.ts"]);
  });

  it("前缀相同但不是子目录的路径不算在工作区内", () => {
    expect(breadcrumbSegments("/ws-other/a.ts", "/ws")).toEqual(["a.ts"]);
  });
});

describe("EditorBreadcrumb", () => {
  afterEach(cleanup);

  it("逐段显示路径，最后一段是当前文件", () => {
    const { container } = render(
      <EditorBreadcrumb filePath="/ws/src/utils/greet.ts" workspaceRoot="/ws" />,
    );
    const items = [...container.querySelectorAll(".breadcrumb-item")].map((el) => el.textContent);
    expect(items).toEqual(["src", "utils", "greet.ts"]);
    expect(container.querySelector(".breadcrumb-item--current")?.textContent).toBe("greet.ts");
    expect(container.querySelector(".breadcrumb")).toBeTruthy();
  });

  it("超过 4 段时折叠中间，保留第一段和最后两段", () => {
    const { container } = render(
      <EditorBreadcrumb filePath="/ws/a/b/c/d/e/file.ts" workspaceRoot="/ws" />,
    );
    const items = [...container.querySelectorAll(".breadcrumb-item")].map((el) => el.textContent);
    expect(items).toEqual(["a", "…", "e", "file.ts"]);
  });
});
