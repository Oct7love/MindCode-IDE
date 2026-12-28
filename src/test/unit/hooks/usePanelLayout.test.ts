import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { usePanelLayout } from "../../../renderer/hooks/usePanelLayout";

function resizeTo(width: number): void {
  act(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    window.dispatchEvent(new Event("resize"));
  });
}

describe("usePanelLayout", () => {
  const original = window.innerWidth;
  beforeEach(() => resizeTo(1440));
  afterEach(() => resizeTo(original));

  it("无项目时默认收起，手动打开后不回弹，项目切换时恢复上次选择", () => {
    const { result, rerender } = renderHook(
      (workspace: string | null) => usePanelLayout(workspace),
      { initialProps: null as string | null },
    );
    expect(result.current.explorerVisible).toBe(false);
    act(() => result.current.openSidebar());
    expect(result.current.explorerVisible).toBe(true);
    rerender("/demo");
    act(() => result.current.toggleSidebar());
    rerender("/other");
    expect(result.current.explorerVisible).toBe(true);
    rerender("/demo");
    expect(result.current.explorerVisible).toBe(false);
  });
  it("窄窗口手动展开抽屉后小幅缩放不收起", () => {
    const { result } = renderHook(() => usePanelLayout());
    resizeTo(800);
    expect(result.current.aiVisible).toBe(false);
    act(() => result.current.toggleAI());
    resizeTo(850);
    expect(result.current.aiDrawer).toBe(true);
    expect(result.current.aiVisible).toBe(true);
    act(() => result.current.toggleAI());
    resizeTo(1440);
    expect(result.current.aiVisible).toBe(false);
  });
  it("默认两侧都显示，宽度取规格默认值", () => {
    const { result } = renderHook(() => usePanelLayout());
    expect(result.current.explorerVisible).toBe(true);
    expect(result.current.showAI).toBe(true);
    expect(result.current.sidebarWidth).toBe(228);
    expect(result.current.aiPanelWidth).toBe(368);
  });

  it("窗口变窄时自动让出资源管理器，变宽后回来", () => {
    const { result } = renderHook(() => usePanelLayout());
    resizeTo(980);
    expect(result.current.explorerVisible).toBe(false);
    expect(result.current.sidebarCollapsed).toBe(true);
    expect(result.current.showAI).toBe(true);
    resizeTo(1440);
    expect(result.current.explorerVisible).toBe(true);
  });

  it("窄窗口里主动打开侧栏，AI 面板让出；变宽后两侧都在", () => {
    const { result } = renderHook(() => usePanelLayout());
    resizeTo(980);
    act(() => result.current.toggleSidebar());
    expect(result.current.explorerVisible).toBe(true);
    expect(result.current.showAI).toBe(false);
    resizeTo(1440);
    expect(result.current.explorerVisible).toBe(true);
    expect(result.current.showAI).toBe(true);
  });

  it("手动关掉的 AI 面板不会因为窗口变化自己回来", () => {
    const { result } = renderHook(() => usePanelLayout());
    act(() => result.current.setShowAI(false));
    resizeTo(980);
    resizeTo(1920);
    expect(result.current.showAI).toBe(false);
    act(() => result.current.openAI());
    expect(result.current.showAI).toBe(true);
  });

  it("被自动让出的一侧保持挂载（只是不显示），手动关掉的才卸载", () => {
    const { result } = renderHook(() => usePanelLayout());
    resizeTo(980);
    expect(result.current.explorerVisible).toBe(false);
    expect(result.current.explorerMounted).toBe(true);
    expect(result.current.aiMounted).toBe(true);
    act(() => result.current.toggleSidebar());
    expect(result.current.showAI).toBe(false);
    expect(result.current.aiMounted).toBe(true);
    act(() => result.current.setSidebarCollapsed(true));
    expect(result.current.explorerMounted).toBe(false);
  });

  it("在宽窗口里开合过侧栏，之后窗口变窄仍然先让出资源管理器", () => {
    const { result } = renderHook(() => usePanelLayout());
    act(() => result.current.toggleSidebar());
    act(() => result.current.toggleSidebar());
    expect(result.current.explorerVisible).toBe(true);
    resizeTo(980);
    expect(result.current.explorerVisible).toBe(false);
    expect(result.current.showAI).toBe(true);
  });

  it("窄窗口里的优先顺序只在冲突期间有效：变宽放下两侧后，再变窄回到默认规则", () => {
    const { result } = renderHook(() => usePanelLayout());
    resizeTo(980);
    act(() => result.current.toggleSidebar());
    expect(result.current.showAI).toBe(false);
    resizeTo(1440);
    resizeTo(980);
    expect(result.current.explorerVisible).toBe(false);
    expect(result.current.showAI).toBe(true);
  });

  it("原有的 setSidebarCollapsed 与 setShowAI 写法仍然可用", () => {
    const { result } = renderHook(() => usePanelLayout());
    act(() => result.current.setSidebarCollapsed((prev: boolean) => !prev));
    expect(result.current.sidebarCollapsed).toBe(true);
    act(() => result.current.setSidebarCollapsed(false));
    expect(result.current.sidebarCollapsed).toBe(false);
    act(() => result.current.setShowAI((prev: boolean) => !prev));
    expect(result.current.showAI).toBe(false);
  });
});
