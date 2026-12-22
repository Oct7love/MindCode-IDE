import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, type RenderResult } from "@testing-library/react";
import { BottomPanel, type BottomPanelTab } from "../../../renderer/components/BottomPanel";
import { iconGlyphs } from "../styles/css-helpers";

const { clearTerminal } = vi.hoisted(() => ({ clearTerminal: vi.fn() }));

vi.mock("../../../renderer/components/Terminal", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return {
    Terminal: forwardRef<{ clear: () => void }>((_props, ref) => {
      useImperativeHandle(ref, () => ({ clear: clearTerminal }));
      return <div data-testid="terminal-stub" />;
    }),
  };
});
vi.mock("../../../renderer/components/LSP", () => ({
  DiagnosticsPanel: ({
    onJumpToLocation,
  }: {
    onJumpToLocation?: (file: string, line: number, column: number) => void;
  }) => (
    <button
      data-testid="diagnostics-stub"
      onClick={() => onJumpToLocation?.("/ws/src/a.ts", 3, 5)}
    />
  ),
}));
vi.mock("../../../renderer/components/MetricsDashboard", () => ({
  MetricsDashboard: () => <div data-testid="metrics-stub" />,
}));

type Handlers = Record<
  "onTabChange" | "onClose" | "onResizeStart" | "onOpenFile",
  ReturnType<typeof vi.fn>
>;

function renderPanel(activeTab: BottomPanelTab = "terminal"): RenderResult & Handlers {
  const handlers: Handlers = {
    onTabChange: vi.fn(),
    onClose: vi.fn(),
    onResizeStart: vi.fn(),
    onOpenFile: vi.fn(),
  };
  const utils = render(
    <BottomPanel height={240} activeTab={activeTab} workspacePath="/ws" isVisible {...handlers} />,
  );
  return { ...utils, ...handlers };
}

describe("BottomPanel", () => {
  beforeEach(() => clearTerminal.mockClear());
  afterEach(cleanup);

  it("只有一层页签栏：终端、问题、性能", () => {
    const { container } = renderPanel();
    expect(container.querySelectorAll('[role="tablist"]')).toHaveLength(1);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "终端",
      "问题",
      "性能",
    ]);
    expect(container.querySelector(".bottom-panel > .bottom-panel-tabs")).toBeTruthy();
  });

  it("激活的页签带 aria-selected，并显示对应的内容", () => {
    renderPanel("diagnostics");
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    expect(screen.getByTestId("diagnostics-stub")).toBeTruthy();
    expect(screen.queryByTestId("metrics-stub")).toBeNull();
  });

  it("点击页签切换", () => {
    const { onTabChange } = renderPanel();
    fireEvent.click(screen.getByRole("tab", { name: "问题" }));
    fireEvent.click(screen.getByRole("tab", { name: "性能" }));
    expect(onTabChange.mock.calls).toEqual([["diagnostics"], ["performance"]]);
  });

  it("终端页签下有“清空”，点击调用终端的 clear；其他页签下没有", () => {
    renderPanel("terminal");
    fireEvent.click(screen.getByTestId("bottom-panel-clear"));
    expect(clearTerminal).toHaveBeenCalledTimes(1);
    cleanup();
    renderPanel("performance");
    expect(screen.queryByTestId("bottom-panel-clear")).toBeNull();
  });

  it("关闭按钮始终存在", () => {
    const { onClose } = renderPanel("diagnostics");
    fireEvent.click(screen.getByTestId("bottom-panel-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "关闭面板" })).toBeTruthy();
  });

  it("切到别的页签时终端只是隐藏，不卸载：切回来输出和历史都还在", () => {
    renderPanel("diagnostics");
    const terminal = screen.getByTestId("terminal-stub");
    expect(terminal.closest("[hidden]")).toBeTruthy();
    cleanup();
    renderPanel("terminal");
    expect(screen.getByTestId("terminal-stub").closest("[hidden]")).toBeNull();
  });

  it("点击一条问题：打开文件并带上行列号", () => {
    const { onOpenFile } = renderPanel("diagnostics");
    fireEvent.click(screen.getByTestId("diagnostics-stub"));
    expect(onOpenFile).toHaveBeenCalledWith("/ws/src/a.ts", "a.ts", { line: 3, column: 5 });
  });

  it("没有图标字形", () => {
    const { container } = renderPanel();
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });
});
