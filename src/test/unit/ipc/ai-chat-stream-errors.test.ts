/**
 * 聊天流（ai-chat-stream）发给页面的报错：
 * 连接中途断开时 Node 报的是 "aborted"。用户点停止时主进程不会向页面发任何东西，
 * 所以凡是发到页面的报错都不是用户取消，不能显示成“已停止”。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { listeners, chatStream, fakeProviderModule } = vi.hoisted(() => {
  const chatStream = vi.fn();
  const fakeProviderModule = (): new () => object =>
    class FakeProvider {
      setModel(): this {
        return this;
      }
      chatStream(...args: unknown[]): unknown {
        return chatStream(...args);
      }
    };
  return {
    listeners: {} as Record<string, (...args: unknown[]) => unknown>,
    chatStream,
    fakeProviderModule,
  };
});

vi.mock("../../../main/ipc/provider-handlers", () => ({
  registerProviders: vi.fn(),
  providers: () => ({
    resolve: (model: string) => ({
      option: { model },
      apiKey: "fake",
      provider: { format: "anthropic" },
    }),
    describe: (model: string) => ({ model, provider: "测试供应商" }),
  }),
}));
vi.mock("electron", () => ({
  ipcMain: {
    on: (channel: string, fn: (...args: unknown[]) => unknown) => {
      listeners[channel] = fn;
    },
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => {
      listeners[channel] = fn;
    },
  },
}));
vi.mock("../../../core/ai/providers/claude", () => ({ ClaudeProvider: fakeProviderModule() }));
vi.mock("../../../core/ai/providers/openai", () => ({ OpenAIProvider: fakeProviderModule() }));

import { registerAIHandlers } from "../../../main/ipc/ai-handlers";
import type { IPCContext } from "../../../main/ipc/types";

const mainSender = { id: "main", isDestroyed: () => false, send: vi.fn() };
const ctx: IPCContext = {
  getMainWindow: () => ({ webContents: mainSender }) as never,
  isDev: false,
  getWorkspacePath: () => null,
  setWorkspacePath: () => {},
};

interface ErrorPayload {
  error: string;
  errorType: string;
}

function sentErrors(): ErrorPayload[] {
  return mainSender.send.mock.calls
    .filter(([channel]) => channel === "ai-stream-error")
    .map(([, payload]) => payload as ErrorPayload);
}

describe("ai-chat-stream 的报错", () => {
  beforeEach(() => {
    chatStream.mockReset();
    mainSender.send.mockReset();
    registerAIHandlers(ctx);
  });

  it("流中途断开而用户没有点停止：页面收到的都是网络错误，没有“已停止”", async () => {
    chatStream.mockImplementation(async (_messages: unknown, cb: { onError: (e: Error) => void }) =>
      cb.onError(new Error("aborted")),
    );
    listeners["ai-chat-stream"](
      { sender: mainSender },
      { model: "claude-sonnet-5-5", messages: [{ role: "user", content: "hi" }], requestId: "r1" },
    );
    await new Promise((r) => setTimeout(r, 30));

    const errors = sentErrors();
    expect(errors).toHaveLength(1);
    for (const e of errors) {
      expect(e.error).toContain("网络连接失败");
      expect(e.errorType).toBe("network");
    }
  });
});
