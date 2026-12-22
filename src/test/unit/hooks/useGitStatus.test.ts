import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  NO_GIT,
  requestGitRefresh,
  summarizeGit,
  useGitStatus,
} from "../../../renderer/hooks/useGitStatus";

const git = window.mindcode.git;
const ok = <T>(data: T): { success: true; data: T } => ({ success: true, data });

describe("summarizeGit", () => {
  it("干净的仓库", () => {
    expect(summarizeGit("main", [])).toEqual({
      isRepo: true,
      branch: "main",
      staged: 0,
      unstaged: 0,
      changed: 0,
      files: [],
    });
  });

  it("按是否暂存分别计数，changed 是改动文件总数", () => {
    const files = [
      { path: "a.ts", status: "M", staged: true },
      { path: "b.ts", status: "M", staged: false },
      { path: "c.ts", status: "??", staged: false },
    ];
    expect(summarizeGit("feature", files)).toMatchObject({
      branch: "feature",
      staged: 1,
      unstaged: 2,
      changed: 3,
      files,
    });
  });

  it("NO_GIT 表示不是仓库", () => {
    expect(NO_GIT).toEqual({
      isRepo: false,
      branch: "",
      staged: 0,
      unstaged: 0,
      changed: 0,
      files: [],
    });
  });
});

describe("useGitStatus", () => {
  beforeEach(() => {
    vi.mocked(git.isRepo).mockReset().mockResolvedValue(ok(false));
    vi.mocked(git.status).mockReset().mockResolvedValue(ok([]));
    vi.mocked(git.currentBranch).mockReset().mockResolvedValue(ok("main"));
  });

  it("没有工作区时不调用任何 git 接口", () => {
    const { result } = renderHook(() => useGitStatus(null));
    expect(result.current).toEqual(NO_GIT);
    expect(git.isRepo).not.toHaveBeenCalled();
    expect(git.status).not.toHaveBeenCalled();
  });

  it("不是仓库时返回 NO_GIT", async () => {
    const { result } = renderHook(() => useGitStatus("/ws"));
    await waitFor(() => expect(git.isRepo).toHaveBeenCalledWith("/ws"));
    expect(result.current).toEqual(NO_GIT);
    expect(git.status).not.toHaveBeenCalled();
  });

  it("是仓库时返回分支与改动", async () => {
    vi.mocked(git.isRepo).mockResolvedValue(ok(true));
    vi.mocked(git.status).mockResolvedValue(
      ok([
        { path: "a.ts", status: "M", staged: false },
        { path: "b.ts", status: "A", staged: true },
      ]),
    );
    const { result } = renderHook(() => useGitStatus("/ws"));
    await waitFor(() => expect(result.current.isRepo).toBe(true));
    expect(result.current).toMatchObject({ branch: "main", staged: 1, unstaged: 1, changed: 2 });
  });

  it("git 接口返回失败（success: false）时按不是仓库处理，不当成干净的仓库", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(git.isRepo).mockResolvedValue(ok(true));
    vi.mocked(git.status).mockResolvedValue({ success: false, error: "fatal: not a git repo" });
    const { result } = renderHook(() => useGitStatus("/ws"));
    await waitFor(() => expect(git.status).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(result.current).toEqual(NO_GIT);
    vi.mocked(git.isRepo).mockResolvedValue({ success: false, error: "spawn git ENOENT" });
    const second = renderHook(() => useGitStatus("/other"));
    await waitFor(() => expect(git.isRepo).toHaveBeenCalledWith("/other"));
    expect(second.result.current).toEqual(NO_GIT);
    warn.mockRestore();
  });

  it("git 接口抛错时返回 NO_GIT，不向外抛", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(git.isRepo).mockRejectedValue(new Error("git not found"));
    const { result } = renderHook(() => useGitStatus("/ws"));
    await waitFor(() => expect(git.isRepo).toHaveBeenCalled());
    expect(result.current).toEqual(NO_GIT);
    warn.mockRestore();
  });

  it("收到刷新请求或窗口重新获得焦点时立即再取一次", async () => {
    vi.mocked(git.isRepo).mockResolvedValue(ok(true));
    renderHook(() => useGitStatus("/ws"));
    await waitFor(() => expect(git.status).toHaveBeenCalledTimes(1));
    requestGitRefresh();
    await waitFor(() => expect(git.status).toHaveBeenCalledTimes(2));
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(git.status).toHaveBeenCalledTimes(3));
  });

  it("卸载后不再响应刷新请求", async () => {
    vi.mocked(git.isRepo).mockResolvedValue(ok(true));
    const { unmount } = renderHook(() => useGitStatus("/ws"));
    await waitFor(() => expect(git.status).toHaveBeenCalledTimes(1));
    unmount();
    requestGitRefresh();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(git.status).toHaveBeenCalledTimes(1);
  });

  it("换到不是仓库的工作区后清掉上一个仓库的状态", async () => {
    vi.mocked(git.isRepo).mockResolvedValueOnce(ok(true));
    const { result, rerender } = renderHook(({ root }) => useGitStatus(root), {
      initialProps: { root: "/repo" as string | null },
    });
    await waitFor(() => expect(result.current.isRepo).toBe(true));
    rerender({ root: "/plain" });
    await waitFor(() => expect(result.current.isRepo).toBe(false));
  });
});
