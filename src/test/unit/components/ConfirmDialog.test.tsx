import React from "react";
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

  /** 像真实面板那样：确认框和消息区、输入区是同一个容器里的兄弟 */
  function renderInPanel(onCancel = vi.fn()): {
    panel: HTMLElement;
    input: HTMLTextAreaElement;
    apply: HTMLButtonElement;
    unmountDialog: () => void;
  } {
    const Panel: React.FC<{ open: boolean }> = ({ open }) => (
      <div data-testid="panel">
        <div data-testid="messages">
          <button type="button">应用</button>
        </div>
        <div data-testid="composer">
          <textarea aria-label="输入" />
        </div>
        {open && <ConfirmDialog call={CALL} onConfirm={vi.fn()} onCancel={onCancel} />}
      </div>
    );
    const first = render(<Panel open={false} />);
    const input = screen.getByLabelText("输入") as HTMLTextAreaElement;
    input.focus();
    first.rerender(<Panel open />);
    return {
      panel: screen.getByTestId("panel"),
      input,
      apply: screen.getByRole("button", { name: "应用", hidden: true }) as HTMLButtonElement,
      unmountDialog: () => first.rerender(<Panel open={false} />),
    };
  }

  it("打开时接管焦点（落在“取消”上），是模态框；关闭后焦点回到原来的地方", () => {
    const { input, unmountDialog } = renderInPanel();
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "取消" }));
    unmountDialog();
    expect(document.activeElement).toBe(input);
  });

  it("打开期间背景不可操作：消息区与输入区都是 inert，关闭后恢复", () => {
    const { unmountDialog } = renderInPanel();
    expect(screen.getByTestId("messages").hasAttribute("inert")).toBe(true);
    expect(screen.getByTestId("composer").hasAttribute("inert")).toBe(true);
    unmountDialog();
    expect(screen.getByTestId("messages").hasAttribute("inert")).toBe(false);
    expect(screen.getByTestId("composer").hasAttribute("inert")).toBe(false);
  });

  it("Tab 只在框内的两个按钮之间循环，到不了背景里的“应用”", () => {
    renderInPanel();
    const cancel = screen.getByRole("button", { name: "取消" });
    const confirm = screen.getByRole("button", { name: "确认" });
    confirm.focus();
    fireEvent.keyDown(confirm, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(confirm);
  });

  it("Esc 只取消这一次确认：按键不再传给背景里“按 Esc 停止生成”的处理", () => {
    const onCancel = vi.fn();
    const stopGeneration = vi.fn();
    renderInPanel(onCancel);
    document.addEventListener("keydown", stopGeneration);
    fireEvent.keyDown(screen.getByRole("button", { name: "取消" }), { key: "Escape" });
    document.removeEventListener("keydown", stopGeneration);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(stopGeneration).not.toHaveBeenCalled();
  });

  it("焦点在编辑器里时不抢焦点，编辑器里的 Esc 也不会取消操作", () => {
    const editor = document.createElement("textarea");
    document.body.appendChild(editor);
    editor.focus();
    const onCancel = vi.fn();
    render(<ConfirmDialog call={CALL} onConfirm={vi.fn()} onCancel={onCancel} />);
    expect(document.activeElement).toBe(editor);
    fireEvent.keyDown(editor, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
    editor.remove();
  });

  it("按 Esc 等于取消", () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog call={CALL} onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
