import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ToolBlock } from "../../../renderer/components/AIPanel/ToolBlock";
import { iconGlyphs } from "../styles/css-helpers";

vi.mock("../../../renderer/components/MarkdownRenderer", () => ({
  highlightCode: (code: string) => [code],
  getLanguageFromPath: () => "ts",
}));
vi.mock("../../../renderer/components/AIPanel/DiffBlock", () => ({
  DiffBlock: () => <div data-testid="diff-stub" />,
}));

describe("ToolBlock", () => {
  afterEach(cleanup);

  it("收起时是一行可点的追踪条：中文名称、路径、线性图标", () => {
    const { container } = render(
      <ToolBlock
        id="t1"
        name="workspace_readFile"
        args={{ path: "src/index.ts" }}
        status="success"
        result={{ content: "x" }}
      />,
    );
    const row = screen.getByRole("button", { name: /读取文件/ });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(row.classList.contains("tool-block-compact")).toBe(true);
    expect(row.textContent).toContain("src/index.ts");
    expect(row.querySelectorAll("svg").length).toBeGreaterThanOrEqual(2);
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
    expect(container.textContent).not.toMatch(/Read File/);
  });

  it("点击展开：小标题是中文，成功时显示结果", () => {
    const { container } = render(
      <ToolBlock
        id="t1"
        name="git_status"
        args={{}}
        status="success"
        result={{ files: ["a.ts"] }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Git 状态/ }));
    const text = container.textContent ?? "";
    expect(text).toContain("参数");
    expect(text).toContain("结果");
    expect(text).not.toMatch(/Arguments|Result/);
    expect(iconGlyphs(text)).toEqual([]);
    expect(screen.getByRole("button", { name: "复制" })).toBeTruthy();
  });

  it("失败时展开后有“错误”和原因", () => {
    const { container } = render(
      <ToolBlock
        id="t1"
        name="terminal_execute"
        args={{ command: "ls" }}
        status="failed"
        error="命令被拒绝"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /终端/ }));
    expect(container.textContent).toContain("错误");
    expect(container.textContent).toContain("命令被拒绝");
  });

  it("四种状态各有标记，进行中的是转圈而不是字形", () => {
    for (const status of ["pending", "running", "success", "failed"] as const) {
      const { container } = render(
        <ToolBlock id={status} name="workspace_search" args={{ query: "foo" }} status={status} />,
      );
      expect(container.querySelector(`.tool-status--${status}`), status).toBeTruthy();
      expect(iconGlyphs(container.textContent ?? ""), status).toEqual([]);
      cleanup();
    }
  });

  it("不认识的工具名和状态照常显示", () => {
    const { container } = render(
      <ToolBlock id="t1" name="foo_bar" args={{ a: 1 }} status={"weird" as never} />,
    );
    expect(container.textContent).toContain("foo bar");
  });

  it("写文件的工具条也用中文名称，没有字形", () => {
    for (const status of ["pending", "running", "failed", "success"] as const) {
      const { container } = render(
        <ToolBlock
          id={status}
          name="workspace_writeFile"
          args={{ path: "src/a.ts", content: "const a = 1;" }}
          status={status}
          error={status === "failed" ? "写入失败" : undefined}
        />,
      );
      // 写入中和写完之后显示的是差异块
      const isRow = status === "pending" || status === "failed";
      if (isRow) expect(container.textContent, status).toContain("写入文件");
      expect(iconGlyphs(container.textContent ?? ""), status).toEqual([]);
      cleanup();
    }
  });
});
