import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, type RenderResult } from "@testing-library/react";
import { EditorTabs } from "../../../renderer/components/EditorTabs";

const FILES = [
  { id: "1", name: "index.ts", path: "/ws/src/index.ts" },
  { id: "2", name: "README.md", path: "/ws/README.md", isDirty: true },
];

function renderTabs(
  openFiles = FILES,
  activeFileId: string | null = "1",
): RenderResult & Record<"onSwitchFile" | "onCloseFile", ReturnType<typeof vi.fn>> {
  const handlers = { onSwitchFile: vi.fn(), onCloseFile: vi.fn() };
  const utils = render(
    <EditorTabs openFiles={openFiles} activeFileId={activeFileId} {...handlers} />,
  );
  return { ...utils, ...handlers };
}

describe("EditorTabs", () => {
  afterEach(cleanup);

  it("没有打开文件时不渲染任何东西", () => {
    const { container } = renderTabs([], null);
    expect(container.innerHTML).toBe("");
  });

  it("是一个 tablist，激活的标签带 aria-selected 与 active 类", () => {
    renderTabs();
    expect(screen.getByRole("tablist")).toBeTruthy();
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[0].classList.contains("active")).toBe(true);
    expect(tabs[1].getAttribute("aria-selected")).toBe("false");
    expect(tabs[1].classList.contains("active")).toBe(false);
  });

  it("未保存的文件带圆点标记和 data-dirty", () => {
    renderTabs();
    expect(screen.getByTestId("editor-tab-dirty-README.md")).toBeTruthy();
    expect(screen.getByTestId("editor-tab-README.md").getAttribute("data-dirty")).toBe("true");
    expect(screen.queryByTestId("editor-tab-dirty-index.ts")).toBeNull();
    expect(screen.getByTestId("editor-tab-index.ts").getAttribute("data-dirty")).toBe("false");
  });

  it("点击标签切换文件；点击关闭按钮只关闭，不切换", () => {
    const { onSwitchFile, onCloseFile } = renderTabs();
    fireEvent.click(screen.getByTestId("editor-tab-README.md"));
    expect(onSwitchFile).toHaveBeenCalledWith("2");
    onSwitchFile.mockClear();
    fireEvent.click(screen.getByTestId("editor-tab-close-README.md"));
    expect(onCloseFile).toHaveBeenCalledWith("2");
    expect(onSwitchFile).not.toHaveBeenCalled();
  });

  it("关闭按钮有可读的名称", () => {
    renderTabs();
    expect(screen.getByRole("button", { name: "关闭 index.ts" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "关闭 README.md" })).toBeTruthy();
  });

  it("保留 tabs-wrapper 与 tab 类名", () => {
    const { container } = renderTabs();
    expect(container.querySelector(".tabs-wrapper .tab.active")).toBeTruthy();
  });

  it("激活的标签会被滚进可见范围：标签多到放不下时也看得到当前是哪个", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const { rerender } = render(
      <EditorTabs
        openFiles={FILES}
        activeFileId="1"
        onSwitchFile={vi.fn()}
        onCloseFile={vi.fn()}
      />,
    );
    scrollIntoView.mockClear();
    rerender(
      <EditorTabs
        openFiles={FILES}
        activeFileId="2"
        onSwitchFile={vi.fn()}
        onCloseFile={vi.fn()}
      />,
    );
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    const target = scrollIntoView.mock.contexts[0] as HTMLElement;
    expect(target.getAttribute("aria-selected")).toBe("true");
    expect(scrollIntoView.mock.calls[0][0]).toMatchObject({ inline: "nearest", block: "nearest" });
  });
});
