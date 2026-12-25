/** 差异块的待确认操作：中文文案，三个入口都在 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DiffBlock } from "../../../renderer/components/AIPanel/DiffBlock";

afterEach(cleanup);

describe("DiffBlock 待确认的操作", () => {
  it("应用、拒绝、在编辑器中打开都是中文，点了调用各自的处理", () => {
    const onApply = vi.fn();
    const onReject = vi.fn();
    const onOpenInEditor = vi.fn();
    const { container } = render(
      <DiffBlock
        filePath="src/a.ts"
        oldContent={"const a = 1;\n"}
        newContent={"const a = 2;\n"}
        onApply={onApply}
        onReject={onReject}
        onOpenInEditor={onOpenInEditor}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "应用" }));
    fireEvent.click(screen.getByRole("button", { name: "拒绝" }));
    fireEvent.click(screen.getByRole("button", { name: "在编辑器中打开" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(onOpenInEditor).toHaveBeenCalledTimes(1);
    const text = container.textContent ?? "";
    for (const english of ["Apply", "Reject", "Open in Editor"]) {
      expect(text).not.toContain(english);
    }
  });

  it("图标来自统一的线性图标，没有实心的内联图标；视图切换是一对开关", () => {
    const { container } = render(
      <DiffBlock
        filePath="src/a.ts"
        oldContent={"const a = 1;\n"}
        newContent={"const a = 2;\n"}
        onApply={vi.fn()}
        onReject={vi.fn()}
        onOpenInEditor={vi.fn()}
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

  it("待确认时只有“应用”是主按钮，“拒绝”和“在编辑器中打开”是次级按钮", () => {
    render(
      <DiffBlock
        filePath="src/a.ts"
        oldContent="a"
        newContent="b"
        onApply={vi.fn()}
        onReject={vi.fn()}
        onOpenInEditor={vi.fn()}
      />,
    );
    const apply = screen.getByRole("button", { name: "应用" });
    expect(apply.classList.contains("mc-button--primary")).toBe(true);
    for (const name of ["拒绝", "在编辑器中打开"]) {
      const button = screen.getByRole("button", { name });
      expect(button.classList.contains("mc-button"), name).toBe(true);
      expect(button.classList.contains("mc-button--primary"), name).toBe(false);
    }
  });

  it("标题栏显示文件名、目录和增删行数；改动直接可见，前面没改的收起", () => {
    const before = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
    const after = before.map((l, i) => (i === 19 ? "changed" : l));
    const { container } = render(
      <DiffBlock
        filePath="src/store/tasks.ts"
        oldContent={before.join("\n")}
        newContent={after.join("\n")}
        isApplied
      />,
    );
    expect(container.querySelector(".diff-block-filename")?.textContent).toBe("tasks.ts");
    expect(container.querySelector(".diff-block-path")?.textContent).toBe("src/store");
    expect(container.querySelector(".diff-stat")?.textContent).toBe("+1-1");
    expect(screen.getByText("changed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "已隐藏 16 行未改动代码" })).toBeTruthy();
    expect(container.querySelector<HTMLElement>(".diff-view")?.style.maxHeight).toBe("260px");
  });

  it("已应用 / 已拒绝显示成一行状态文字，不再有按钮", () => {
    const { rerender } = render(
      <DiffBlock filePath="a.ts" oldContent="a" newContent="b" onApply={vi.fn()} isApplied />,
    );
    expect(screen.getByText("已应用")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "应用" })).toBeNull();
    rerender(
      <DiffBlock filePath="a.ts" oldContent="a" newContent="b" onApply={vi.fn()} isRejected />,
    );
    expect(screen.getByText("已拒绝")).toBeTruthy();
  });
});
