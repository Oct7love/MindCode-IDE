/** 新建 / 重命名用的输入框对话框，删除用的确认对话框 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ConfirmDialog, InputDialog } from "../../../renderer/components/Dialogs";

afterEach(cleanup);

type InputProps = Partial<React.ComponentProps<typeof InputDialog>>;
const input = (extra: InputProps = {}): ReturnType<typeof render> =>
  render(
    <InputDialog
      isOpen
      title="新建文件"
      placeholder="输入文件名"
      confirmText="创建"
      onConfirm={vi.fn()}
      onCancel={vi.fn()}
      {...extra}
    />,
  );
const field = (): HTMLInputElement => screen.getByPlaceholderText("输入文件名");

describe("InputDialog", () => {
  it("是模态对话框，打开就能输入，已有的名字全选；文件名不做拼写检查", () => {
    input({ defaultValue: "a.ts" });
    expect(screen.getByRole("dialog", { name: "新建文件" }).getAttribute("aria-modal")).toBe(
      "true",
    );
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 4]);
    expect(field().getAttribute("spellcheck")).toBe("false");
    expect(field().getAttribute("autocomplete")).toBe("off");
  });

  it("回车提交去掉首尾空白的文字；空的不能提交；输入法选字的回车不算", () => {
    const onConfirm = vi.fn();
    input({ onConfirm });
    const create = screen.getByRole<HTMLButtonElement>("button", { name: "创建" });
    expect(create.disabled).toBe(true);
    fireEvent.keyDown(field(), { key: "Enter" });
    fireEvent.change(field(), { target: { value: "  新文件.ts " } });
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onConfirm).toHaveBeenCalledWith("新文件.ts");
  });

  it("输入法选字时的 Esc 是取消拼音，不关闭对话框", () => {
    const onCancel = vi.fn();
    input({ onCancel });
    fireEvent.keyDown(field(), { key: "Escape", isComposing: true });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("点了对话框里的空白或文字，焦点仍在框内，Esc 照样能关", () => {
    input();
    // 不能聚焦的元素被点中时浏览器会把焦点交给 body，按键就到不了对话框
    expect(screen.getByRole("dialog").getAttribute("tabindex")).toBe("-1");
  });

  it("提交之后、关闭之前连按不会建两次", () => {
    const onConfirm = vi.fn();
    input({ onConfirm, defaultValue: "a.ts" });
    fireEvent.click(screen.getByRole("button", { name: "创建" }));
    fireEvent.click(screen.getByRole("button", { name: "创建" }));
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("Esc、点“取消”、点对话框外面都是取消；从输入框里拖选到外面松手不算", () => {
    const onCancel = vi.fn();
    const { container } = input({ onCancel });
    fireEvent.keyDown(field(), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    const overlay = container.querySelector(".dialog-overlay")!;
    fireEvent.mouseDown(overlay);
    expect(onCancel).toHaveBeenCalledTimes(3);
    fireEvent.mouseDown(field());
    fireEvent.click(overlay);
    expect(onCancel).toHaveBeenCalledTimes(3);
  });
});

describe("ConfirmDialog", () => {
  const confirm = (extra: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) =>
    render(
      <ConfirmDialog
        isOpen
        title="确认删除"
        message="确定要删除文件 {subject} 吗？此操作不可撤销。"
        subject="TaskCard.tsx"
        confirmText="删除"
        danger
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
        {...extra}
      />,
    );

  it("文件名用行内代码样式，不加引号；删除是危险按钮", () => {
    const { container } = confirm();
    expect(container.querySelector(".dialog-message")?.textContent).toBe(
      "确定要删除文件 TaskCard.tsx 吗？此操作不可撤销。",
    );
    expect(container.querySelector(".dialog-message code")?.textContent).toBe("TaskCard.tsx");
    const remove = screen.getByRole("button", { name: "删除" });
    expect(remove.classList.contains("mc-button--danger")).toBe(true);
  });

  it("连点“删除”只删一次；下次打开又能用", () => {
    const onConfirm = vi.fn();
    const props = { title: "确认删除", message: "删除？", confirmText: "删除", onCancel: vi.fn() };
    const { rerender } = render(<ConfirmDialog isOpen onConfirm={onConfirm} {...props} />);
    const remove = (): HTMLElement => screen.getByRole("button", { name: "删除" });
    fireEvent.click(remove());
    fireEvent.click(remove());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    rerender(<ConfirmDialog isOpen={false} onConfirm={onConfirm} {...props} />);
    rerender(<ConfirmDialog isOpen onConfirm={onConfirm} {...props} />);
    fireEvent.click(remove());
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it("名字里恰好有占位符也照样显示", () => {
    const { container } = confirm({ subject: "{subject}.ts" });
    expect(container.querySelector(".dialog-message code")?.textContent).toBe("{subject}.ts");
  });

  it("焦点先落在“取消”上，Tab 只在两个按钮之间循环；关闭后焦点回到原处", () => {
    const before = document.createElement("button");
    document.body.appendChild(before);
    before.focus();
    const { unmount } = confirm();
    const cancel = screen.getByRole("button", { name: "取消" });
    const remove = screen.getByRole("button", { name: "删除" });
    expect(document.activeElement).toBe(cancel);
    remove.focus();
    fireEvent.keyDown(remove, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(remove);
    unmount();
    expect(document.activeElement).toBe(before);
    before.remove();
  });
});
