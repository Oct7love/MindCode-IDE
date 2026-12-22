import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ContextChip } from "../../../renderer/components/AIPanel/ContextChip";
import type { ContextItem } from "../../../renderer/stores";
import { iconGlyphs } from "../styles/css-helpers";

const item = (type: string, extra: Partial<ContextItem> = {}): ContextItem =>
  ({
    id: type,
    type,
    label: `${type}.ts`,
    data: { path: `/ws/${type}.ts` },
    ...extra,
  }) as ContextItem;

describe("ContextChip", () => {
  afterEach(cleanup);

  it("每种类型都用线性图标，没有图标字形", () => {
    for (const type of ["file", "selection", "folder", "symbol", "error", "terminal", "diff"]) {
      const { container } = render(<ContextChip item={item(type)} onRemove={vi.fn()} />);
      expect(container.querySelector(".ai-context-chip svg"), type).toBeTruthy();
      expect(iconGlyphs(container.textContent ?? ""), type).toEqual([]);
      cleanup();
    }
  });

  it("显示名称，完整路径放在提示里", () => {
    const { container } = render(<ContextChip item={item("file")} onRemove={vi.fn()} />);
    const label = container.querySelector(".ai-context-chip-label") as HTMLElement;
    expect(label.textContent).toBe("file.ts");
    expect(label.title).toBe("/ws/file.ts");
  });

  it("移除按钮带可读的名称，点击回调", () => {
    const onRemove = vi.fn();
    render(<ContextChip item={item("file")} onRemove={onRemove} />);
    fireEvent.click(screen.getByRole("button", { name: "移除 file.ts" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("锁定的上下文没有移除按钮", () => {
    render(<ContextChip item={item("file", { locked: true })} onRemove={vi.fn()} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("不认识的类型按文件显示，不报错", () => {
    const { container } = render(<ContextChip item={item("mystery")} onRemove={vi.fn()} />);
    expect(container.querySelector(".ai-context-chip svg")).toBeTruthy();
  });
});
