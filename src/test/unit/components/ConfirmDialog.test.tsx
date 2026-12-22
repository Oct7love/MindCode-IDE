import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ConfirmDialog } from "../../../renderer/components/AIPanel/ConfirmDialog";
import { iconGlyphs } from "../styles/css-helpers";

const CALL = {
  id: "t1",
  name: "workspace_writeFile",
  args: { path: "src/a.ts", content: "x" },
  status: "pending" as const,
};

describe("ConfirmDialog", () => {
  afterEach(cleanup);

  it("说明要执行的是什么：中文工具名和参数", () => {
    const { container } = render(
      <ConfirmDialog call={CALL} onConfirm={vi.fn()} onCancel={vi.fn()} />,
    );
    const dialog = container.querySelector(".unified-confirm-dialog") as HTMLElement;
    expect(dialog.getAttribute("role")).toBe("alertdialog");
    expect(dialog.textContent).toContain("确认执行");
    expect(dialog.textContent).toContain("写入文件");
    expect(dialog.textContent).toContain("src/a.ts");
    expect(iconGlyphs(dialog.textContent ?? "")).toEqual([]);
    expect(dialog.querySelector("svg")).toBeTruthy();
  });

  it("两个按钮在 .unified-confirm-actions 里，各自回调", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { container } = render(
      <ConfirmDialog call={CALL} onConfirm={onConfirm} onCancel={onCancel} />,
    );
    expect(container.querySelectorAll(".unified-confirm-actions button")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "确认" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("按 Esc 等于取消", () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog call={CALL} onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
