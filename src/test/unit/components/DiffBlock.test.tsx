/** 写文件后的改动：文件名、增删行数、差异和一行状态；写入只能经过确认，这里没有“应用” */
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DiffBlock } from "../../../renderer/components/AIPanel/DiffBlock";

afterEach(cleanup);

describe("DiffBlock", () => {
  it("图标来自统一的线性图标，没有实心的内联图标；视图切换是一对开关", () => {
    const { container } = render(
      <DiffBlock
        filePath="src/a.ts"
        oldContent={"const a = 1;\n"}
        newContent={"const a = 2;\n"}
        status="已保留修改"
      />,
    );
    expect(container.querySelectorAll('svg[fill="currentColor"]')).toHaveLength(0);
    const unified = screen.getByRole("button", { name: "统一视图" });
    const split = screen.getByRole("button", { name: "分栏视图" });
    expect(unified.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(split);
    expect(split.getAttribute("aria-pressed")).toBe("true");
    expect(unified.getAttribute("aria-pressed")).toBe("false");
  });

  it("标题栏显示文件名、目录和增删行数；改动直接可见，前面没改的收起", () => {
    const before = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
    const after = before.map((l, i) => (i === 19 ? "changed" : l));
    const { container } = render(
      <DiffBlock
        filePath="src/store/tasks.ts"
        oldContent={before.join("\n")}
        newContent={after.join("\n")}
        status="已保留修改"
      />,
    );
    expect(container.querySelector(".diff-block-filename")?.textContent).toBe("tasks.ts");
    expect(container.querySelector(".diff-block-path")?.textContent).toBe("src/store");
    expect(container.querySelector(".diff-stat")?.textContent).toBe("+1-1");
    expect(screen.getByText("changed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "已隐藏 16 行未改动代码" })).toBeTruthy();
    expect(container.querySelector<HTMLElement>(".diff-view")?.style.maxHeight).toBe("260px");
  });

  it("状态是一行文字；除了切换视图和复制，没有别的按钮", () => {
    render(<DiffBlock filePath="a.ts" oldContent="a" newContent="b" status="已保留修改" />);
    expect(screen.getByText("已保留修改")).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "统一视图",
      "分栏视图",
      "复制新内容",
    ]);
  });
});
