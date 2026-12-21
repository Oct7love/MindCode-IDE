/**
 * 行内补全流（ai:completion-stream）的回归测试：
 * - 非主窗口发来的请求不得触发模型调用（与聊天流一致的 validateSender）。
 * - 补全流须登记为流会话：关窗/退出时 abortAllStreamSessions 能中止底层请求，
 *   否则关窗后补全仍在后台生成、继续消耗 token。
 * - 正常结束后会话被移除，不在会话表里堆积。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { listeners, chatStream, fakeProviderModule } = vi.hoisted(() => {
  const chatStream = vi.fn();
  // 所有 Provider 换成同一个假实现：只记录 chatStream 收到的回调（含 signal），不联网。
  const fakeProviderModule = (): new () => object =>
    class FakeProvider {
      setModel(): this {
        return this;
      }
      chatStream(...args: unknown[]): unknown {
        return chatStream(...args);
      }
      probeCapabilities(): Promise<void> {
        return Promise.resolve();
      }
    };
  return {
    listeners: {} as Record<string, (...args: unknown[]) => unknown>,
    chatStream,
    fakeProviderModule,
  };
});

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

// 所有 Provider 换成同一个假实现：只记录 chatStream 收到的回调（含 signal），不联网。
vi.mock("../../../core/ai/providers/claude", () => ({ ClaudeProvider: fakeProviderModule() }));
vi.mock("../../../core/ai/providers/openai", () => ({ OpenAIProvider: fakeProviderModule() }));
vi.mock("../../../core/ai/providers/deepseek", () => ({ DeepSeekProvider: fakeProviderModule() }));
vi.mock("../../../core/ai/providers/gemini", () => ({ GeminiProvider: fakeProviderModule() }));
vi.mock("../../../core/ai/providers/glm", () => ({ GLMProvider: fakeProviderModule() }));
vi.mock("../../../core/ai/providers/codesuc", () => ({ CodesucProvider: fakeProviderModule() }));
vi.mock("../../../core/ai/completion-context", () => ({
  buildCompletionContext: vi.fn(async () => ({})),
}));
vi.mock("../../../core/ai/completion-prompt", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateCompletionMessages: vi.fn(() => []),
}));

import { registerAIHandlers, abortAllStreamSessions } from "../../../main/ipc/ai-handlers";
import { buildCompletionContext } from "../../../core/ai/completion-context";
import { getActiveStreamCount } from "../../../main/ipc/ai-stream-sessions";
import type { IPCContext } from "../../../main/ipc/types";

const mainSender = { id: "main", isDestroyed: () => false, send: vi.fn() };
const ctx: IPCContext = {
  getMainWindow: () => ({ webContents: mainSender }) as never,
  isDev: false,
  getWorkspacePath: () => null,
  setWorkspacePath: () => {},
};

/** typedOn 不返回处理函数的 Promise：触发后等一轮宏任务，让异步处理跑完 */
async function fire(event: unknown, req: unknown): Promise<void> {
  listeners["ai:completion-stream"](event, req);
  await new Promise((r) => setTimeout(r, 0));
}

let seq = 0;
function request(): {
  filePath: string;
  code: string;
  cursorLine: number;
  cursorColumn: number;
  requestId: string;
} {
  seq += 1;
  return {
    filePath: `/w/file-${seq}.ts`,
    code: `const x${seq} = 1;\n`,
    cursorLine: 1,
    cursorColumn: 1,
    requestId: `comp-test-${seq}`,
  };
}

beforeEach(() => {
  abortAllStreamSessions();
  for (const k of Object.keys(listeners)) delete listeners[k];
  chatStream.mockReset();
  mainSender.send.mockReset();
  registerAIHandlers(ctx);
});

describe("ai:completion-stream", () => {
  it("非主窗口的请求不调用模型，也不回发任何消息", async () => {
    const injected = { id: "iframe", isDestroyed: () => false, send: vi.fn() };
    await fire({ sender: injected }, request());
    expect(chatStream).not.toHaveBeenCalled();
    expect(injected.send).not.toHaveBeenCalled();
  });

  it("关窗/退出时 abortAllStreamSessions 会中止正在生成的补全请求", async () => {
    chatStream.mockImplementation(() => new Promise(() => {}));
    void listeners["ai:completion-stream"]({ sender: mainSender }, request());
    await vi.waitFor(() => expect(chatStream).toHaveBeenCalled());

    const signal = (chatStream.mock.calls[0][1] as { signal?: AbortSignal }).signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal!.aborted).toBe(false);

    abortAllStreamSessions();
    expect(signal!.aborted).toBe(true);
  });

  it("补全正常结束后会话被移除", async () => {
    chatStream.mockImplementation(
      async (_m: unknown, cb: { onToken: (t: string) => void; onComplete: () => void }) => {
        cb.onToken("y");
        cb.onComplete();
      },
    );
    await fire({ sender: mainSender }, request());
    expect(getActiveStreamCount()).toBe(0);
    expect(mainSender.send).toHaveBeenCalledWith(
      "ai:completion-stream-done",
      expect.objectContaining({ fullText: "y" }),
    );
  });
  it("准备上下文期间窗口已关闭：不再发起模型请求", async () => {
    let destroyed = false;
    const closing = { id: "main", isDestroyed: () => destroyed, send: vi.fn() };
    const closingCtx: IPCContext = {
      ...ctx,
      getMainWindow: () => ({ webContents: closing }) as never,
    };
    for (const k of Object.keys(listeners)) delete listeners[k];
    registerAIHandlers(closingCtx);
    vi.mocked(buildCompletionContext).mockImplementationOnce(async () => {
      destroyed = true; // 模拟上下文构建过程中关窗
      return {} as never;
    });
    await fire({ sender: closing }, request());
    expect(chatStream).not.toHaveBeenCalled();
    expect(getActiveStreamCount()).toBe(0);
  });

  it("中止后 provider 再报错：不回发错误，会话已移除", async () => {
    let onError: ((e: Error) => void) | undefined;
    chatStream.mockImplementation((_m: unknown, cb: { onError: (e: Error) => void }) => {
      onError = cb.onError;
      return new Promise(() => {});
    });
    void listeners["ai:completion-stream"]({ sender: mainSender }, request());
    await vi.waitFor(() => expect(onError).toBeDefined());
    abortAllStreamSessions();
    onError!(Object.assign(new Error("aborted"), { name: "AbortError" }));
    expect(mainSender.send).not.toHaveBeenCalled();
    expect(getActiveStreamCount()).toBe(0);
  });

  it("provider 正常报错：回发错误并移除会话", async () => {
    chatStream.mockImplementation(async (_m: unknown, cb: { onError: (e: Error) => void }) => {
      cb.onError(new Error("boom"));
    });
    await fire({ sender: mainSender }, request());
    expect(mainSender.send).toHaveBeenCalledWith(
      "ai:completion-stream-error",
      expect.objectContaining({ error: "boom" }),
    );
    expect(getActiveStreamCount()).toBe(0);
  });

  it("provider 抛异常：回发错误并移除会话", async () => {
    chatStream.mockRejectedValue(new Error("network down"));
    await fire({ sender: mainSender }, request());
    expect(mainSender.send).toHaveBeenCalledWith(
      "ai:completion-stream-error",
      expect.objectContaining({ error: "network down" }),
    );
    expect(getActiveStreamCount()).toBe(0);
  });
});
