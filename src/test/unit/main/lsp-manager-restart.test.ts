/**
 * P2-13 回归测试：LSP 服务器崩溃后的自动重启上限与退避。
 *
 * 契约（lsp-manager.ts 中 proc.on("exit") 的注释所描述的意图）：
 * - 非正常退出（code !== 0）时自动重启，**按语言**累计最多 3 次；
 * - 退避指数增长 2s → 4s → 8s；
 * - 用满 3 次后再崩溃就不再重启，服务器保持下线；
 * - 只有显式 stop(language) 才清零该语言的重启预算。
 *
 * 关键点：重启走的是 start()，而 start() 每次都会新建 LSPServer 记录。
 * 所以计数必须保存在 manager 上——否则每次重启都把计数刷回 0，
 * 上限永远够不着，崩溃的服务器会每 2 秒无限重启。
 *
 * 用根目录 __mocks__/child_process.ts 顶掉 spawn（vitest 对 node 内置模块
 * 只认根目录手写 mock），用假定时器推进退避。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("child_process");

import { spawnedProcesses, resetSpawnedProcesses } from "../../../../__mocks__/child_process";
import { LSPManager } from "../../../main/lsp-manager";

const LANG = "typescript";

/** 已经拉起过的进程数 = 首次启动 + 自动重启次数 */
const spawnCount = (): number => spawnedProcesses.length;

/** 让第 index 个子进程非正常退出，然后把时钟推进 ms 毫秒 */
async function crashAndAdvance(index: number, ms: number): Promise<void> {
  spawnedProcesses[index].emitExit(1);
  await vi.advanceTimersByTimeAsync(ms);
}

/** 把某个 manager 的重启预算用满（3 次重启，共 4 次 spawn） */
async function exhaustRestartBudget(manager: LSPManager): Promise<void> {
  void manager.start(LANG);
  await crashAndAdvance(0, 2000);
  await crashAndAdvance(1, 4000);
  await crashAndAdvance(2, 8000);
}

beforeEach(() => {
  vi.useFakeTimers();
  resetSpawnedProcesses();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("LSPManager 自动重启（P2-13）", () => {
  it("非正常退出后按 2s / 4s / 8s 指数退避重启", async () => {
    const manager = new LSPManager();
    void manager.start(LANG);
    expect(spawnCount()).toBe(1);

    // 第 1 次崩溃 → 2s 后重启
    spawnedProcesses[0].emitExit(1);
    await vi.advanceTimersByTimeAsync(1999);
    expect(spawnCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(spawnCount()).toBe(2);

    // 第 2 次崩溃 → 4s 后重启（退避必须翻倍，而不是又是 2s）
    spawnedProcesses[1].emitExit(1);
    await vi.advanceTimersByTimeAsync(3999);
    expect(spawnCount()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(spawnCount()).toBe(3);

    // 第 3 次崩溃 → 8s 后重启
    spawnedProcesses[2].emitExit(1);
    await vi.advanceTimersByTimeAsync(7999);
    expect(spawnCount()).toBe(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(spawnCount()).toBe(4);
  });

  it("用满 3 次重启后再崩溃不再重启", async () => {
    const manager = new LSPManager();
    await exhaustRestartBudget(manager);
    expect(spawnCount()).toBe(4);

    // 第 4 次崩溃：预算已用尽，等多久都不该再拉起进程
    await crashAndAdvance(3, 600_000);
    expect(spawnCount()).toBe(4);
  });

  it("显式 stop() 会清零该语言的重启预算", async () => {
    const manager = new LSPManager();
    await exhaustRestartBudget(manager);
    await crashAndAdvance(3, 600_000);
    expect(spawnCount()).toBe(4);

    await manager.stop(LANG);

    void manager.start(LANG); // 用户手动重启
    expect(spawnCount()).toBe(5);

    // 预算已重置，这次崩溃又能自动重启
    await crashAndAdvance(4, 2000);
    expect(spawnCount()).toBe(6);
  });

  it("正常退出（code 0）不触发自动重启", async () => {
    const manager = new LSPManager();
    void manager.start(LANG);
    spawnedProcesses[0].emitExit(0);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(spawnCount()).toBe(1);
  });

  it("显式 stop() 触发的 SIGTERM 退出不被当成崩溃", async () => {
    const manager = new LSPManager();
    void manager.start(LANG);
    expect(spawnCount()).toBe(1);

    // stop() 内部先发 LSP shutdown 请求（3s 超时后被自身 catch 吞掉），再 kill()；
    // kill 让假进程以 code=null / SIGTERM 退出，正是会被误判成崩溃的那条路径。
    const stopping = manager.stop(LANG);
    await vi.advanceTimersByTimeAsync(3000);
    await stopping;

    await vi.advanceTimersByTimeAsync(600_000);
    expect(spawnCount()).toBe(1);
    expect(manager.getStatus(LANG)).toBeNull();
  });

  it("外部信号杀掉进程（code null 但非我方 stop）仍然自动重启", async () => {
    const manager = new LSPManager();
    void manager.start(LANG);

    // 外部 SIGKILL / OOM：code 同样是 null，但不是我们发起的，必须照常重启。
    // 这条用来防止"把 code === null 一律当作干净退出"的过度抑制式修法。
    spawnedProcesses[0].emitExit(null, "SIGKILL");
    await vi.advanceTimersByTimeAsync(2000);
    expect(spawnCount()).toBe(2);
  });
});
