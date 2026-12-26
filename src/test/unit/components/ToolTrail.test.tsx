/** 工具记录：少的平铺，多的收成一行；模型在调用之间说的话跟着那一步；写文件单独显示差异 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ToolTrail } from "../../../renderer/components/AIPanel/ToolTrail";
import type { ToolCallStatus } from "../../../renderer/stores";

vi.mock("../../../renderer/components/MarkdownRenderer", () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <div data-testid="md">{content}</div>,
  highlightCode: (code: string) => [code],
  getLanguageFromPath: () => "text",
}));
vi.mock("../../../renderer/components/AIPanel/WriteFileToolBlock", () => ({
  WriteFileToolBlock: ({ filePath }: { filePath: string }) => (
    <div data-testid="write">{filePath}</div>
  ),
}));

const read = (n: number, extra: Partial<ToolCallStatus> = {}): ToolCallStatus => ({
  id: `r${n}`,
  name: "workspace_readFile",
  args: { path: `src/f${n}.ts` },
  status: "success",
  ...extra,
});
const rows = (root: ParentNode): string[] =>
  [...root.querySelectorAll(".tool-compact-path")].map((el) => el.textContent ?? "");
const summary = (): HTMLElement => screen.getByRole("button", { name: /^已执行/ });

afterEach(cleanup);

describe("ToolTrail", () => {
  it("两步以内平铺，不加汇总行", () => {
    const { container } = render(<ToolTrail calls={[read(1), read(2)]} active={false} />);
    expect(rows(container)).toEqual(["src/f1.ts", "src/f2.ts"]);
    expect(screen.queryByRole("button", { name: /^已执行/ })).toBeNull();
  });

  it("三步及以上，结束后只留一行汇总；点开看到全部，再点收起", () => {
    const { container } = render(<ToolTrail calls={[read(1), read(2), read(3)]} active={false} />);
    expect(rows(container)).toEqual([]);
    expect(summary().textContent).toBe("已执行 3 步 · 读取 f1.ts、读取 f2.ts 等");
    expect(summary().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(summary());
    expect(rows(container)).toEqual(["src/f1.ts", "src/f2.ts", "src/f3.ts"]);
    fireEvent.click(summary());
    expect(rows(container)).toEqual([]);
  });

  it("还在进行时，汇总下面显示最新一步", () => {
    const calls = [read(1), read(2), read(3, { status: "running", note: "再看第三个。" })];
    const { container } = render(<ToolTrail calls={calls} active />);
    expect(rows(container)).toEqual(["src/f3.ts"]);
    expect(screen.getByTestId("md").textContent).toBe("再看第三个。");
    expect(summary().querySelector(".tool-status-spinner")).toBeTruthy();
  });

  it("有失败时写明几步失败，仍然收起", () => {
    const calls = [read(1), read(2, { status: "failed", error: "没有这个文件" }), read(3)];
    const { container } = render(<ToolTrail calls={calls} active={false} />);
    expect(screen.getByText("1 步失败")).toBeTruthy();
    expect(rows(container)).toEqual([]);
    // 部分失败是警告；全都失败才是红叉
    expect(container.querySelector(".tool-status--warn")).toBeTruthy();
    cleanup();
    const failed = [1, 2, 3].map((n) => read(n, { status: "failed", error: "没有权限" }));
    const all = render(<ToolTrail calls={failed} active={false} />);
    expect(all.container.querySelector(".tool-status--failed")).toBeTruthy();
  });

  it("有一步被拒绝时，收起的那一行也看得出来：不打勾，写明几步已拒绝", () => {
    const calls = [read(1), read(2), read(3, { status: "failed", error: "用户取消" })];
    const { container } = render(<ToolTrail calls={calls} active={false} />);
    expect(summary().getAttribute("aria-label")).toBe(
      "已执行 2 步 · 读取 f1.ts、读取 f2.ts，1 步已拒绝",
    );
    expect(screen.getByText("1 步已拒绝")).toBeTruthy();
    expect(container.querySelector(".tool-status--success")).toBeNull();
    expect(container.querySelector(".tool-status--declined")).toBeTruthy();
  });

  it("写文件不收进汇总，前后的步骤各自成组", () => {
    const write: ToolCallStatus = {
      id: "w",
      name: "workspace_writeFile",
      args: { path: "src/a.ts", content: "x" },
      status: "success",
      note: "开始改。",
    };
    render(<ToolTrail calls={[read(1), read(2), read(3), write, read(4)]} active={false} />);
    expect(screen.getAllByRole("button", { name: /^已执行/ })).toHaveLength(1);
    expect(screen.getByTestId("write").textContent).toBe("src/a.ts");
    expect(screen.getByTestId("md").textContent).toBe("开始改。");
  });
});
