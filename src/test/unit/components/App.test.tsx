/**
 * App 编辑主流程：打开已保存的文件并编辑。
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
