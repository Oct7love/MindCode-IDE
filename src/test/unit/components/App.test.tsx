/**
 * App 编辑主流程：打开已保存的文件并编辑。
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import App from "../../../renderer/App";
import { useFileStore } from "../../../renderer/stores";

// Monaco 无法在 jsdom 中加载；这里测的是 App 的保存接线，编辑动作直接写入 store。
vi.mock("../../../renderer/components/CodeEditor", async () => {
  const { forwardRef } = await import("react");
  return { default: forwardRef(() => null) };
});
vi.mock("../../../renderer/services/startupOptimizer", () => ({
  markStartupPoint: vi.fn(),
  deferNonCriticalResources: vi.fn(),
  precompileMonacoLanguages: vi.fn(),
}));

const FILE = { id: "a", path: "/ws/a.ts", name: "a.ts", content: "saved\n" };

/**
 * Chromium 要求定时器以 window 为 this 调用，否则抛 Illegal invocation；
 * jsdom 与 Node 不校验，不补上就测不到线上的白屏。
 */
function enforceTimerReceiver(): void {
  for (const name of ["setTimeout", "clearTimeout"] as const) {
    const native = globalThis[name] as (...args: unknown[]) => unknown;
    vi.stubGlobal(name, function (this: unknown, ...args: unknown[]) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return native(...args);
    });
  }
}

async function openSavedFile(): Promise<void> {
  render(<App />);
  await act(async () => {
    useFileStore.getState().openFile(FILE);
  });
}

function edit(content: string): void {
  act(() => useFileStore.getState().updateFileContent(FILE.id, content));
}

describe("App 编辑已保存的文件", () => {
  beforeEach(() => {
    useFileStore.setState(useFileStore.getInitialState());
    vi.mocked(window.mindcode.fs.writeFile).mockClear();
    Element.prototype.scrollIntoView = vi.fn(); // jsdom 未实现，AI 面板会调用
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("连续编辑后界面仍然存在", async () => {
    enforceTimerReceiver();
    await openSavedFile();

    expect(() => {
      edit("saved\nx");
      edit("saved\nxy");
    }).not.toThrow();

    expect(screen.getByTestId("editor-tab-a.ts")).toBeInTheDocument();
  });

  // 自动保存关闭期间的保护：误开启会在用户没有保存时改坏文件。
  it("没有按保存时不写入磁盘", async () => {
    vi.useFakeTimers(); // 须先于渲染：自动保存服务在创建时取用 setTimeout
    await openSavedFile();

    edit("saved\nx");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(window.mindcode.fs.writeFile).not.toHaveBeenCalled();
  });
});

describe("App 窄窗口下的面板", () => {
  const originalWidth = window.innerWidth;

  function setWidth(width: number): void {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  }

  beforeEach(() => {
    useFileStore.setState(useFileStore.getInitialState());
    vi.mocked(window.mindcode.onMenuEvent).mockClear();
    Element.prototype.scrollIntoView = vi.fn();
    setWidth(800);
  });

  afterEach(() => {
    cleanup();
    setWidth(originalWidth);
  });

  it("800px 无项目时默认隐藏两翼，仍可打开 AI 抽屉", async () => {
    render(<App />);
    await act(async () => {
      await Promise.resolve();
    });
    const sidebar = document.querySelector<HTMLElement>(".sidebar");
    expect(sidebar).toBeNull();
    expect(document.querySelector(".ai-drawer")).toHaveAttribute("hidden");
    await act(async () => {
      await menuHandler()("menu:toggleAI");
    });
    expect(document.querySelector(".ai-drawer")).not.toHaveAttribute("hidden");
    expect(document.querySelector(".ai-panel")).not.toBeNull();
    expect(document.querySelector(".sidebar-resizer")).toBeNull();
  });

  it("通过菜单切到某个侧栏页签时，侧栏会显示出来", async () => {
    render(<App />);
    await act(async () => {
      await menuHandler()("menu:showSearch");
    });
    const sidebar = document.querySelector<HTMLElement>(".sidebar");
    expect(sidebar?.hidden).toBe(false);
    expect(document.querySelector(".sidebar-title")?.textContent).toBe("搜索");
  });

  it("切到别的侧栏再切回来，资源管理器还是原来那一个：展开的文件夹不会全收起来", async () => {
    render(<App />);
    await act(async () => {
      await menuHandler()("menu:showExplorer");
    });
    const before = document.querySelector(".explorer-pane");
    expect(before?.hasAttribute("hidden")).toBe(false);
    await act(async () => {
      await menuHandler()("menu:showSearch");
    });
    expect(before?.isConnected).toBe(true);
    expect(before?.hasAttribute("hidden")).toBe(true);
    await act(async () => {
      await menuHandler()("menu:showExplorer");
    });
    expect(document.querySelector(".explorer-pane")).toBe(before);
    expect(before?.hasAttribute("hidden")).toBe(false);
  });

  it("F5 和多文件重构快捷键不再打开面板", () => {
    render(<App />);
    const title = document.querySelector(".sidebar-title")?.textContent;
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "F5" }));
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "I", ctrlKey: true, shiftKey: true }),
      );
    });
    expect(document.querySelector(".sidebar-title")?.textContent).toBe(title);
    expect(document.body.textContent).not.toContain("多文件重构");
    expect(document.querySelector('[data-testid="activity-debug"]')).toBeNull();
  });
});

/** App 注册给菜单的回调；实现是 async 函数，返回的 Promise 可以等待。 */
function menuHandler(): (event: string, data?: unknown) => Promise<void> {
  const call = vi.mocked(window.mindcode.onMenuEvent).mock.lastCall;
  if (!call) throw new Error("App 没有注册菜单事件");
  return call[0] as (event: string, data?: unknown) => Promise<void>;
}

describe("App 离开前确认未保存的更改", () => {
  let confirmSpy: MockInstance<typeof window.confirm>;

  beforeEach(() => {
    useFileStore.setState(useFileStore.getInitialState());
    vi.mocked(window.mindcode.onMenuEvent).mockClear();
    Element.prototype.scrollIntoView = vi.fn();
    confirmSpy = vi.spyOn(window, "confirm");
  });

  afterEach(() => {
    cleanup();
    confirmSpy.mockRestore();
  });

  it("从菜单打开其他文件夹时取消，已打开的标签仍在", async () => {
    await openSavedFile();
    edit("saved\nx");
    confirmSpy.mockReturnValue(false);

    await act(async () => {
      await menuHandler()("menu:openFolder", "/ws2");
    });

    expect(screen.getByTestId("editor-tab-a.ts")).toBeInTheDocument();
  });

  it("有未保存的更改时拦下窗口卸载", async () => {
    await openSavedFile();
    edit("saved\nx");

    expect(unloadIsBlocked()).toBe(true);
  });

  it("未命名草稿写了内容也会拦下", () => {
    render(<App />);
    act(() => {
      const id = useFileStore.getState().createNewFile();
      useFileStore.getState().updateFileContent(id, "draft");
    });

    expect(unloadIsBlocked()).toBe(true);
  });

  it("没有未保存的更改时不拦卸载", async () => {
    await openSavedFile();

    expect(unloadIsBlocked()).toBe(false);
  });

  // 点一下 AI 回复里的代码块就会打开预览标签；它只是对话内容的副本，也无法保存
  it("只打开了没改过的 AI 预览时不拦卸载", () => {
    render(<App />);
    act(() => useFileStore.getState().openPreviewFile("preview-1.ts", "const a = 1;\n", "ai"));

    expect(unloadIsBlocked()).toBe(false);
  });

  it("改过的 AI 预览仍会拦下", () => {
    render(<App />);
    act(() => {
      useFileStore.getState().openPreviewFile("preview-1.ts", "const a = 1;\n", "ai");
      const preview = useFileStore.getState().openFiles.find((f) => f.isPreview);
      if (!preview) throw new Error("预览标签没有打开");
      useFileStore.getState().updateFileContent(preview.id, "const a = 2;\n");
    });

    expect(unloadIsBlocked()).toBe(true);
  });
});

/** 关窗、重载、退出时页面都会先收到可取消的 beforeunload；返回这次卸载是否被拦下。 */
function unloadIsBlocked(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
