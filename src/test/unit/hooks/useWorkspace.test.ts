/**
 * 切换文件夹前的未保存保护：用户取消时，主进程工作区、打开的标签和编辑内容都保持原样。
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { useWorkspace } from "../../../renderer/hooks/useWorkspace";
import { useFileStore } from "../../../renderer/stores";

const FILE = { id: "a", path: "/ws/a.ts", name: "a.ts", content: "saved\n" };

// 与主进程 fs:setWorkspace 成功时的返回结构一致
const setWorkspaceIPC = vi.fn().mockResolvedValue({ success: true });
let confirmSpy: MockInstance<typeof window.confirm>;

function openFileInWorkspace(edited: boolean): void {
  const store = useFileStore.getState();
  store.setWorkspace("/ws", "ws");
  store.openFile(FILE);
  if (edited) store.updateFileContent(FILE.id, "edited\n");
}

function openFileContents(): string[] {
  return useFileStore.getState().openFiles.map((f) => f.content);
}

describe("切换文件夹前确认未保存的更改", () => {
  beforeEach(() => {
    useFileStore.setState(useFileStore.getInitialState());
    localStorage.clear();
    setWorkspaceIPC.mockClear();
    window.mindcode.fs.setWorkspace = setWorkspaceIPC;
    confirmSpy = vi.spyOn(window, "confirm");
  });

  afterEach(() => {
    confirmSpy.mockRestore();
  });

  it("有未保存的更改时切换文件夹，用户取消则保持原样", async () => {
    openFileInWorkspace(true);
    vi.mocked(window.mindcode.fs.openFolder).mockResolvedValueOnce("/ws2");
    confirmSpy.mockReturnValue(false);
    const { result } = renderHook(() => useWorkspace());

    let opened: string | null | undefined;
    await act(async () => {
      opened = await result.current.handleOpenFolder();
    });

    expect(opened).toBeNull();
    expect(setWorkspaceIPC).not.toHaveBeenCalled();
    expect(useFileStore.getState().workspaceRoot).toBe("/ws");
    expect(openFileContents()).toEqual(["edited\n"]);
  });

  it("用户确认放弃后才切换文件夹", async () => {
    openFileInWorkspace(true);
    vi.mocked(window.mindcode.fs.openFolder).mockResolvedValueOnce("/ws2");
    confirmSpy.mockReturnValue(true);
    const { result } = renderHook(() => useWorkspace());

    let opened: string | null | undefined;
    await act(async () => {
      opened = await result.current.handleOpenFolder();
    });

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(opened).toBe("/ws2");
    expect(setWorkspaceIPC).toHaveBeenCalledWith("/ws2");
    expect(useFileStore.getState().workspaceRoot).toBe("/ws2");
    expect(openFileContents()).toEqual([]);
  });

  it("没有未保存的更改时直接切换，不弹确认", async () => {
    openFileInWorkspace(false);
    vi.mocked(window.mindcode.fs.openFolder).mockResolvedValueOnce("/ws2");
    const { result } = renderHook(() => useWorkspace());

    await act(async () => {
      await result.current.handleOpenFolder();
    });

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(setWorkspaceIPC).toHaveBeenCalledWith("/ws2");
  });

  it("在选目录对话框里取消时不弹确认", async () => {
    openFileInWorkspace(true);
    // openFolder 默认返回 null，即用户在系统对话框里点了取消
    const { result } = renderHook(() => useWorkspace());

    await act(async () => {
      await result.current.handleOpenFolder();
    });

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(openFileContents()).toEqual(["edited\n"]);
  });

  it("按路径打开（菜单、拖拽、最近项目）同样先确认", async () => {
    openFileInWorkspace(true);
    confirmSpy.mockReturnValue(false);
    const { result } = renderHook(() => useWorkspace());

    let switched: boolean | undefined;
    await act(async () => {
      switched = await result.current.openFolderByPath("/ws2");
    });

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(switched).toBe(false);
    expect(setWorkspaceIPC).not.toHaveBeenCalled();
    expect(openFileContents()).toEqual(["edited\n"]);
  });
});
