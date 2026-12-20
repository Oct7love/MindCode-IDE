/**
 * _typed.ts 行为测试：注册透传、参数透传、推送透传、注册表记录。
 * mock electron.ipcMain 以捕获注册；不启动 Electron。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { handlers, listeners } = vi.hoisted(() => ({
  handlers: {} as Record<string, (...args: unknown[]) => unknown>,
  listeners: {} as Record<string, (...args: unknown[]) => unknown>,
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => {
      handlers[channel] = fn;
    },
    on: (channel: string, fn: (...args: unknown[]) => unknown) => {
      listeners[channel] = fn;
    },
  },
}));

import {
  typedHandle,
  typedOn,
  sendToRenderer,
  getRegisteredChannels,
  resetRegisteredChannelsForTest,
} from "../../../main/ipc/_typed";

describe("_typed.ts", () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k];
    for (const k of Object.keys(listeners)) delete listeners[k];
    resetRegisteredChannelsForTest();
  });

  it("typedHandle 把 handler 原样注册到 ipcMain.handle 并透传参数与返回值", async () => {
    typedHandle("fs:exists", async (_event, targetPath) => ({
      success: true,
      data: targetPath === "/a",
    }));
    expect(Object.keys(handlers)).toEqual(["fs:exists"]);
    const result = await handlers["fs:exists"]({ sender: {} }, "/a");
    expect(result).toEqual({ success: true, data: true });
  });

  it("typedHandle 支持同步返回", async () => {
    typedHandle("get-app-version", () => "1.2.3");
    expect(await handlers["get-app-version"]({ sender: {} })).toBe("1.2.3");
  });

  it("typedOn 注册到 ipcMain.on 并透传参数", () => {
    const seen: number[] = [];
    typedOn("window:showMenu", (_event, x, y) => {
      seen.push(x, y);
    });
    listeners["window:showMenu"]({ sender: {} }, 10, 20);
    expect(seen).toEqual([10, 20]);
  });

  it("sendToRenderer 调用 target.send(channel, payload)；void 载荷只传通道名", () => {
    const send = vi.fn();
    const target = { send, isDestroyed: () => false } as unknown as Electron.WebContents;
    sendToRenderer(target, "theme:change", "dracula");
    sendToRenderer(target, "menu:save");
    expect(send).toHaveBeenNthCalledWith(1, "theme:change", "dracula");
    expect(send).toHaveBeenNthCalledWith(2, "menu:save");
  });

  it("sendToRenderer 对 null/undefined target 静默返回", () => {
    expect(() => sendToRenderer(null, "menu:save")).not.toThrow();
    expect(() => sendToRenderer(undefined, "theme:change", "nord")).not.toThrow();
  });

  it("sendToRenderer 对已销毁的页面静默返回，不调用 send（MC-113：关窗时补全仍在推送）", () => {
    // 真实 Electron 对已销毁的 webContents 调 send 会抛 "Object has been destroyed"
    const send = vi.fn(() => {
      throw new TypeError("Object has been destroyed");
    });
    const target = { send, isDestroyed: () => true } as unknown as Electron.WebContents;
    expect(() => sendToRenderer(target, "menu:save")).not.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  it("注册表记录 invoke 与 send 两类通道名", () => {
    typedHandle("fs:exists", async () => ({ success: true, data: true }));
    typedOn("window:close", () => {});
    expect(getRegisteredChannels()).toEqual({ invoke: ["fs:exists"], send: ["window:close"] });
  });
});

// 编译期负向用例：每一行都必须是类型错误；若某行开始能编译，tsc 会报 "Unused '@ts-expect-error' directive"。
// 函数永不调用，仅供 tsc 检查。
function _contractNegatives(target: Electron.WebContents): void {
  // @ts-expect-error theme:change 需要 string 载荷
  sendToRenderer(target, "theme:change");
  // @ts-expect-error menu:save 无载荷，不得多传
  sendToRenderer(target, "menu:save", "x");
  // @ts-expect-error 通道名不在契约内
  typedHandle("fs:nope", async () => ({ success: true }));
  // @ts-expect-error fs:exists 第一参数是 string，不是 number
  typedHandle("fs:exists", async (_event, n: number) => ({ success: true, data: n > 0 }));
}
