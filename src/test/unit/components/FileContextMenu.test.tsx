/** 文件树的右键菜单：线性图标、不写没有绑定的快捷键、键盘可以操作 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FileContextMenu } from "../../../renderer/components/FileContextMenu";
import { iconGlyphs } from "../styles/css-helpers";

const on = {
  onClose: vi.fn(),
  onNewFile: vi.fn(),
  onNewFolder: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onCopy: vi.fn(),
  onPaste: vi.fn(),
};
type Props = Partial<React.ComponentProps<typeof FileContextMenu>>;
const open = (extra: Props = {}): ReturnType<typeof render> =>
  render(
    <FileContextMenu
      isOpen
      position={{ x: 40, y: 60 }}
      targetPath="/ws/src/a.ts"
      targetName="a.ts"
      isFolder={false}
      hasCopiedPath={false}
      {...on}
      {...extra}
    />,
  );
const item = (name: string): HTMLButtonElement => screen.getByRole("menuitem", { name });

beforeEach(() => Object.values(on).forEach((fn) => fn.mockReset()));
afterEach(cleanup);

describe("FileContextMenu", () => {
  it("列出六项操作，图标都是线性的；文件树没有绑定快捷键，就不写快捷键", () => {
    const { container } = open();
    const items = screen.getAllByRole("menuitem");
    expect(items.map((el) => el.textContent)).toEqual([
      "新建文件",
      "新建文件夹",
      "复制",
      "粘贴",
      "重命名",
      "删除",
    ]);
    expect(items.every((el) => el.querySelector('svg[fill="none"]'))).toBe(true);
    expect(container.querySelector('svg[fill="currentColor"]')).toBeNull();
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("点一项就执行并关闭；在文件上新建，建在它所在的文件夹里", () => {
    open();
    fireEvent.click(item("新建文件"));
    expect(on.onNewFile).toHaveBeenCalledWith("/ws/src");
    expect(on.onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(item("重命名"));
    expect(on.onRename).toHaveBeenCalledWith("/ws/src/a.ts", "a.ts");
  });

  it("不能用的项点了没反应：没有复制过东西时的粘贴，工作区根的重命名和删除", () => {
    open({ isWorkspaceRoot: true, isFolder: true });
    for (const name of ["粘贴", "重命名", "删除"]) {
      expect(item(name).disabled, name).toBe(true);
      fireEvent.click(item(name));
    }
    expect(on.onPaste).not.toHaveBeenCalled();
    expect(on.onDelete).not.toHaveBeenCalled();
    expect(on.onClose).not.toHaveBeenCalled();
  });

  it("方向键在可用的项之间循环，跳过不能用的；Esc 关闭", () => {
    open();
    const menu = screen.getByRole("menu");
    const press = (key: string): void =>
      void fireEvent.keyDown(document.activeElement ?? menu, { key });
    press("ArrowDown");
    expect(document.activeElement).toBe(item("新建文件"));
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown"); // 粘贴不能用，直接到重命名
    expect(document.activeElement).toBe(item("重命名"));
    press("ArrowDown");
    press("ArrowDown");
    expect(document.activeElement).toBe(item("新建文件"));
    press("ArrowUp");
    expect(document.activeElement).toBe(item("删除"));
    press("Escape");
    expect(on.onClose).toHaveBeenCalledTimes(1);
  });

  it("点菜单外面关闭；关闭后焦点回到原来的地方", () => {
    const before = document.createElement("button");
    document.body.appendChild(before);
    before.focus();
    const { rerender } = open();
    expect(screen.getByRole("menu").contains(document.activeElement)).toBe(true);
    fireEvent.mouseDown(document.body);
    expect(on.onClose).toHaveBeenCalledTimes(1);
    rerender(
      <FileContextMenu
        isOpen={false}
        position={{ x: 0, y: 0 }}
        targetPath=""
        targetName=""
        isFolder={false}
        hasCopiedPath={false}
        {...on}
      />,
    );
    expect(document.activeElement).toBe(before);
    before.remove();
  });
});
