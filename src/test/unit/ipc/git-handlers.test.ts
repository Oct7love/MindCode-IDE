/**
 * F3 回归测试：git IPC handlers 的发送者校验（validateSender）。
 *
 * 目标：
 * - 非法 sender（被注入的 iframe/webview）不能触发任何 git handler，尤其是破坏性的
 *   git:discard / git:checkout / git:reset(unstage) 等；且底层 git 进程绝不被 spawn。
 * - 合法 sender（主窗口 webContents）能通过校验，进入真实 git 逻辑并真的 spawn git。
 *
 * child_process 走仓库根的 __mocks__/child_process.ts：vitest 对 **node 内置模块**
 * 只认根级手写 mock，本文件早先用的 `vi.mock("child_process", factory)` 只对测试文件
 * 自身生效，被测的 src/main 模块拿到的仍是真实 child_process（P2-33）。因此那时
 * "spawn 未被调用"是一句空断言，而合法 sender 用例其实真的跑了 `git rev-parse`。
 * 换成手写 mock 后 spawnedProcesses 才是真实的 spawn 记录，断言才有牙齿。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted 确保 handlers 在被 hoist 的 vi.mock factory 中可用（否则触发 TDZ）。
const { handlers } = vi.hoisted(() => ({
  handlers: {} as Record<string, (...args: unknown[]) => unknown>,
}));

// 捕获所有经 ipcMain.handle 注册的 handler。
vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => {
      handlers[channel] = fn;
    },
  },
}));
vi.mock("child_process");

import { spawnedProcesses, resetSpawnedProcesses } from "../../../../__mocks__/child_process";
import { registerGitHandlers } from "../../../main/ipc/git-handlers";
import type { IPCContext } from "../../../main/ipc/types";

// 稳定的主窗口 webContents 引用，validateSender 以引用相等判定。
const mainWebContents = { id: "main" };
const ctx: IPCContext = {
  getMainWindow: () => ({ webContents: mainWebContents }) as never,
  isDev: false,
  getWorkspacePath: () => null,
  setWorkspacePath: () => {},
};

const legalEvent = { sender: mainWebContents } as never;
const illegalEvent = { sender: { id: "injected-iframe" } } as never;

const UNAUTHORIZED = "ERR_UNAUTHORIZED";

beforeEach(() => {
  for (const k of Object.keys(handlers)) delete handlers[k];
  resetSpawnedProcesses();
  registerGitHandlers(ctx);
});

describe("git handlers validateSender (F3)", () => {
  it("注册了全部 git handler", () => {
    for (const ch of [
      "git:isRepo",
      "git:status",
      "git:currentBranch",
      "git:branches",
      "git:stage",
      "git:unstage",
      "git:commit",
      "git:diff",
      "git:checkout",
      "git:createBranch",
      "git:log",
      "git:discard",
    ]) {
      expect(typeof handlers[ch]).toBe("function");
    }
  });

  it("非法 sender 触发任何 handler 都被拒且不 spawn git", async () => {
    for (const ch of Object.keys(handlers)) {
      const pending = handlers[ch](illegalEvent, "/tmp/x", "arg2");
      // execGit 在 await 之前就同步 spawn，所以守卫一旦失效这里立刻能看到 spawn 记录，
      // 而不必等 handler 结束（真跑起来的 git 在假进程下永远不会结束）。
      expect(spawnedProcesses).toEqual([]);
      const res = (await pending) as { success: boolean; errorCode?: string };
      expect(res.success).toBe(false);
      expect(res.errorCode).toBe(UNAUTHORIZED);
    }
  });

  it("非法 sender 特别拦截破坏性 git:discard / git:checkout", async () => {
    const discardPending = handlers["git:discard"](illegalEvent, "/repo", "a.ts");
    const checkoutPending = handlers["git:checkout"](illegalEvent, "/repo", "main");
    // 破坏性命令连子进程都不该起
    expect(spawnedProcesses).toEqual([]);
    const discard = (await discardPending) as { errorCode?: string };
    const checkout = (await checkoutPending) as { errorCode?: string };
    expect(discard.errorCode).toBe(UNAUTHORIZED);
    expect(checkout.errorCode).toBe(UNAUTHORIZED);
  });

  it("合法 sender 通过校验并进入真实 git 逻辑（真的 spawn 了 git rev-parse）", async () => {
    const pending = handlers["git:isRepo"](legalEvent, "/nonexistent-repo-xyz") as Promise<{
      success: boolean;
      data?: boolean;
      errorCode?: string;
    }>;

    // execGit 在 Promise executor 里同步 spawn，因此此刻记录已经生成。
    expect(spawnedProcesses).toHaveLength(1);
    expect(spawnedProcesses[0].command).toBe("git");
    expect(spawnedProcesses[0].args).toEqual(["rev-parse", "--git-dir"]);

    // 让假 git 进程以 error 结束：execGit reject → git:isRepo 捕获 → success:true / data:false。
    spawnedProcesses[0].emitError(new Error("mocked-spawn"));
    const res = await pending;
    expect(res.errorCode).not.toBe(UNAUTHORIZED);
    expect(res.success).toBe(true);
    expect(res.data).toBe(false);
  });
});
