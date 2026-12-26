import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";
import { TitleBar } from "../../../renderer/components/TitleBar";
import type { Platform } from "../../../renderer/utils/platform";

const electronAPI = {
  minimizeWindow: vi.fn(),
  maximizeWindow: vi.fn(),
  closeWindow: vi.fn(),
  isMaximized: vi.fn().mockResolvedValue(false),
  showAppMenu: vi.fn(),
  getZoomFactor: vi.fn(() => 1),
};

function setup(
  platform: Platform,
  overrides: Record<string, unknown> = {},
): Record<string, ReturnType<typeof vi.fn>> {
  const handlers = {
    onToggleSidebar: vi.fn(),
    onToggleBottomPanel: vi.fn(),
    onToggleAI: vi.fn(),
    onSearchClick: vi.fn(),
  };
  render(
    <TitleBar
      platform={platform}
      sidebarVisible={true}
      bottomPanelVisible={false}
      aiVisible={true}
      {...handlers}
      {...overrides}
    />,
  );
  return handlers;
}

describe("TitleBar", () => {
  beforeEach(() => {
    vi.stubGlobal("electronAPI", electronAPI);
    Object.values(electronAPI).forEach((fn) => fn.mockClear());
    electronAPI.getZoomFactor.mockReturnValue(1);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("macOS：不渲染自绘窗口按钮和菜单按钮，给系统红绿灯留位置", () => {
    setup("mac");
    expect(screen.queryByTestId("window-controls")).toBeNull();
    expect(screen.queryByTestId("titlebar-menu")).toBeNull();
    expect(screen.getByTestId("titlebar").classList.contains("titlebar--mac")).toBe(true);
    expect(screen.getByTestId("titlebar-search").textContent).toContain("⇧⌘P");
  });

  it.each(["win", "linux"] as const)("%s：渲染窗口按钮和菜单按钮，不留红绿灯位置", (platform) => {
    setup(platform);
    expect(screen.getByTestId("window-controls")).toBeTruthy();
    expect(screen.getByTestId("window-minimize")).toBeTruthy();
    expect(screen.getByTestId("window-maximize")).toBeTruthy();
    expect(screen.getByTestId("window-close")).toBeTruthy();
    expect(screen.getByTestId("titlebar-menu")).toBeTruthy();
    expect(screen.getByTestId("titlebar").classList.contains("titlebar--mac")).toBe(false);
    expect(screen.getByTestId("titlebar-search").textContent).toContain("Ctrl+Shift+P");
  });

  it("有工作区时是文件搜索（⌘P）；没有工作区时是命令面板（⇧⌘P）", () => {
    setup("mac", { workspaceName: "demo-app" });
    expect(screen.getByTestId("titlebar-search").textContent).toContain("搜索 demo-app");
    expect(screen.getByTestId("titlebar-search").textContent).toContain("⌘P");
    cleanup();
    setup("mac");
    expect(screen.getByTestId("titlebar-search").textContent).toContain("命令面板");
    expect(screen.getByTestId("titlebar-search").textContent).not.toContain("搜索文件");
  });

  it("macOS 的左侧留白跟随页面缩放（缩放比例来自 Electron，不看窗口宽度）", () => {
    electronAPI.getZoomFactor.mockReturnValue(0.8);
    setup("mac");
    const left = (): HTMLElement | null =>
      screen.getByTestId("titlebar").querySelector<HTMLElement>(".titlebar-left");
    expect(left()?.style.paddingLeft).toBe("90px");

    // 缩放变化会触发 resize，留白随之更新
    electronAPI.getZoomFactor.mockReturnValue(1);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(left()?.style.paddingLeft).toBe("72px");
  });

  it("窗口宽度的读数不影响留白：拖动窗口时外宽和视口宽不同步，不能把 Logo 推到红绿灯下面", () => {
    vi.stubGlobal("outerWidth", 1920);
    vi.stubGlobal("innerWidth", 1440);
    setup("mac");
    const left = screen.getByTestId("titlebar").querySelector<HTMLElement>(".titlebar-left");
    expect(left?.style.paddingLeft).toBe("72px");
  });

  it("Windows / Linux 不写内联留白", () => {
    electronAPI.getZoomFactor.mockReturnValue(0.8);
    setup("win");
    const left = screen.getByTestId("titlebar").querySelector<HTMLElement>(".titlebar-left");
    expect(left?.style.paddingLeft).toBe("");
  });

  it("点击搜索入口触发回调", () => {
    const handlers = setup("mac");
    fireEvent.click(screen.getByTestId("titlebar-search"));
    expect(handlers.onSearchClick).toHaveBeenCalledTimes(1);
  });

  it("三个面板开关各自触发回调，并用 aria-pressed 反映状态", () => {
    const handlers = setup("mac", {
      sidebarVisible: true,
      bottomPanelVisible: false,
      aiVisible: true,
    });
    const sidebar = screen.getByTestId("titlebar-toggle-sidebar");
    const panel = screen.getByTestId("titlebar-toggle-panel");
    const ai = screen.getByTestId("titlebar-toggle-ai");
    expect(sidebar.getAttribute("aria-pressed")).toBe("true");
    expect(panel.getAttribute("aria-pressed")).toBe("false");
    expect(ai.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(sidebar);
    fireEvent.click(panel);
    fireEvent.click(ai);
    expect(handlers.onToggleSidebar).toHaveBeenCalledTimes(1);
    expect(handlers.onToggleBottomPanel).toHaveBeenCalledTimes(1);
    expect(handlers.onToggleAI).toHaveBeenCalledTimes(1);
  });

  it("AI 面板关着时开关的 aria-pressed 为 false", () => {
    setup("mac", { aiVisible: false });
    expect(screen.getByTestId("titlebar-toggle-ai").getAttribute("aria-pressed")).toBe("false");
  });

  it("开关的提示文字带当前平台的快捷键", () => {
    setup("mac");
    expect(screen.getByTestId("titlebar-toggle-sidebar").getAttribute("title")).toContain("⌘B");
    expect(screen.getByTestId("titlebar-toggle-ai").getAttribute("title")).toContain("⌘L");
    cleanup();
    setup("win");
    expect(screen.getByTestId("titlebar-toggle-sidebar").getAttribute("title")).toContain("Ctrl+B");
  });

  it("Windows：窗口按钮调用对应的窗口接口，菜单按钮弹出应用菜单", () => {
    setup("win");
    fireEvent.click(screen.getByTestId("window-minimize"));
    fireEvent.click(screen.getByTestId("window-maximize"));
    fireEvent.click(screen.getByTestId("window-close"));
    fireEvent.click(screen.getByTestId("titlebar-menu"));
    expect(electronAPI.minimizeWindow).toHaveBeenCalledTimes(1);
    expect(electronAPI.maximizeWindow).toHaveBeenCalledTimes(1);
    expect(electronAPI.closeWindow).toHaveBeenCalledTimes(1);
    expect(electronAPI.showAppMenu).toHaveBeenCalledTimes(1);
  });
});
