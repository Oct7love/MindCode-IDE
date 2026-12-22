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
});
