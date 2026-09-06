/**
 * child_process 的手写 mock。
 *
 * 为什么放在仓库根的 __mocks__/：vitest 对 **node 内置模块** 只认根目录下的
 * __mocks__ 手写 mock。仓库里既有的 `vi.mock("child_process", factory)` 写法
 * 只对调用它的测试文件本身生效——被测的 src/main 模块拿到的仍然是真实的
 * child_process（已实测：LSPManager 在那种写法下真的 spawn 了 rust-analyzer）。
 *
 * 只有显式写了 `vi.mock("child_process")` 的测试文件才会拿到本文件。
 */
import { vi } from "vitest";

const actual = await vi.importActual<typeof import("child_process")>("child_process");

type ExitHandler = (code: number | null, signal: NodeJS.Signals | null) => void;

/** 一个假子进程句柄，测试可用它触发 exit / error 事件 */
export interface SpawnedFake {
  command: string;
  args: readonly string[];
  killed: boolean;
  /** 触发 'exit' 事件；signal 退出用 code=null（与真实 ChildProcess 一致） */
  emitExit: (code: number | null, signal?: NodeJS.Signals | null) => void;
  /** 触发 'error' 事件 */
  emitError: (err: Error) => void;
}

/** 按 spawn 调用顺序记录的假子进程 */
export const spawnedProcesses: SpawnedFake[] = [];

/** 清空记录；在 beforeEach 里调用 */
export function resetSpawnedProcesses(): void {
  spawnedProcesses.length = 0;
}

export const spawn = vi.fn((command: string, args: readonly string[] = []) => {
  const exitHandlers: ExitHandler[] = [];
  const errorHandlers: Array<(err: Error) => void> = [];
  // 真实 ChildProcess 的 'exit' 只会派发一次；用它挡住"已退出的进程被 kill 再补一次 exit"。
  let exited = false;
  const fake: SpawnedFake = {
    command,
    args,
    killed: false,
    emitExit: (code, signal = null) => {
      exited = true;
      for (const handler of exitHandlers) handler(code, signal);
    },
    emitError: (err) => {
      for (const handler of errorHandlers) handler(err);
    },
  };
  const proc = {
    stdout: { on: (): void => {} },
    stderr: { on: (): void => {} },
    stdin: { write: (): void => {} },
    // 真实进程收到 SIGTERM 后会以 code=null / signal="SIGTERM" 退出，
    // 这一点正是"显式 stop() 会不会被误判成崩溃"的关键，所以照实模拟。
    // 已经退出（或已经被 kill 过）的进程不会再发 exit——真实 ChildProcess 的
    // 'exit' 恰好派发一次，这里照同样的语义收敛。
    kill: (): void => {
      if (fake.killed || exited) return;
      fake.killed = true;
      fake.emitExit(null, "SIGTERM");
    },
    on(event: string, cb: (...args: never[]) => void) {
      if (event === "exit") exitHandlers.push(cb as unknown as ExitHandler);
      if (event === "error") errorHandlers.push(cb as unknown as (err: Error) => void);
      return proc;
    },
  };
  spawnedProcesses.push(fake);
  return proc;
});

export const exec = actual.exec;
export const execFile = actual.execFile;
export const execFileSync = actual.execFileSync;
export const execSync = actual.execSync;
export const fork = actual.fork;
export const spawnSync = actual.spawnSync;
export default { ...actual, spawn };
