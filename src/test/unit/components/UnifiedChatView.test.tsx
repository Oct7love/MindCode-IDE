/**
 * 对话视图的整条链路：发送 → 模型要求写文件 → 对话流里出现确认 → 允许后才写盘。
 * 引擎、store、工具服务都是真的，只替换 window.mindcode。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UnifiedChatView } from "../../../renderer/components/AIPanel/UnifiedChatView";
import { useAIStore, useFileStore, type ContextItem } from "../../../renderer/stores";

vi.mock("../../../renderer/services/indexService", () => ({
  collectCodebaseContext: async () => ({ snippets: [], estimatedTokens: 0 }),
  formatCodebaseContext: () => "",
}));

interface Callbacks {
  onToken: (t: string) => void;
  onToolCall: (c: unknown[]) => void;
  onComplete: (t: string) => void;
}
let requests: { messages: { role: string; content: string }[]; cb: Callbacks }[] = [];
const writeFile = vi.fn();
const execute = vi.fn();

const send = async (text: string): Promise<void> => {
  const count = requests.length;
  fireEvent.change(screen.getByLabelText("给 AI 的消息"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() => expect(requests).toHaveLength(count + 1));
};
const answer = (text: string): Promise<void> =>
  act(async () => {
    requests[requests.length - 1].cb.onToken(text);
    requests[requests.length - 1].cb.onComplete(text);
  });
const call = (id: string, name: string, args: object): object => ({ id, name, arguments: args });
const askFor = (...calls: object[]): Promise<void> =>
  act(async () => {
    const { cb } = requests[requests.length - 1];
    cb.onToolCall(calls);
    cb.onComplete("");
  });
const askToWrite = (): Promise<void> =>
  askFor(call("w1", "workspace_writeFile", { path: "src/a.ts", content: "new\n" }));
/** 等确认卡片出现，并等过刚出现时不接受点击的那一会儿 */
const card = async (name: string): Promise<HTMLElement> => {
  const found = await screen.findByRole("group", { name });
  vi.advanceTimersByTime(1000);
  return found;
};

import { useFixtureProviders } from "../providerFixture";
beforeEach(() => {
  useFixtureProviders();
  vi.useFakeTimers({ toFake: ["performance"] });
  requests = [];
  writeFile.mockReset().mockResolvedValue({ success: true });
  execute.mockReset().mockResolvedValue({ success: true, data: { stdout: "" } });
  // jsdom 没有实现滚动
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal("mindcode", {
    ai: {
      chatStreamWithTools: (_m: string, messages: never, _t: unknown, cb: Callbacks) => {
        requests.push({ messages, cb });
        return () => undefined;
      },
    },
    fs: {
      readFile: async () => ({ success: true, data: "old\n" }),
      exists: async () => ({ success: true, data: true }),
      writeFile,
    },
    terminal: { execute },
  });
  useFileStore.setState({ workspaceRoot: "/ws", openFiles: [] });
  useAIStore.setState({
    mode: "agent",
    conversations: [
      {
        id: "A",
        title: "A",
        messages: [{ id: "m0", role: "assistant", content: "", timestamp: new Date() }],
        createdAt: "",
        model: "m",
      },
    ],
    activeConversationId: "A",
    isLoading: false,
    contexts: [],
    messageQueue: [],
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("写文件", () => {
  it("确认卡片出现在对话流里，允许之前不写盘，允许之后才写，写完显示已应用", async () => {
    const { container } = render(<UnifiedChatView />);
    await send("改一下");
    await askToWrite();
    const asking = await card("请求写入文件");
    expect(container.querySelector(".unified-messages")?.contains(asking)).toBe(true);
    expect(container.querySelector(".unified-loading-wrapper")).toBeNull();
    expect(writeFile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "写入文件" }));
    await waitFor(() => expect(writeFile).toHaveBeenCalledWith("/ws/src/a.ts", "new\n"));
    expect(await screen.findByText("已写入工作区（待审阅）")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "请求写入文件" })).toBeNull();
  });

  it("拒绝之后不写盘，把结果告诉模型，由它接着回答", async () => {
    render(<UnifiedChatView />);
    await send("改一下");
    await askToWrite();
    await screen.findByRole("group", { name: "请求写入文件" });
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1].messages.at(-1)).toMatchObject({ role: "tool" });
    expect(requests[1].messages.at(-1)?.content).toContain("用户取消");
    await answer("好，不改了。");
    expect(writeFile).not.toHaveBeenCalled();
    expect(screen.getByText("已拒绝")).toBeTruthy();
    expect(screen.getByText("好，不改了。")).toBeTruthy();
  });
});

describe("运行命令", () => {
  it("读过两个文件之后，同一轮里既要运行命令又要写文件：两次都问得到，各做各的", async () => {
    render(<UnifiedChatView />);
    await send("加上校验");
    await askFor(
      call("r1", "workspace_readFile", { path: "src/a.ts" }),
      call("r2", "workspace_readFile", { path: "package.json" }),
    );
    await waitFor(() => expect(requests).toHaveLength(2));
    await askFor(
      call("t1", "terminal_execute", { command: "npm install zod" }),
      call("w1", "workspace_writeFile", { path: "src/a.ts", content: "new\n" }),
    );
    expect((await card("请求运行命令")).textContent).toContain("npm install zod");
    fireEvent.click(screen.getByRole("button", { name: "运行命令" }));
    await waitFor(() => expect(execute).toHaveBeenCalledWith("npm install zod", "/ws"));
    await card("请求写入文件");
    expect(writeFile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "写入文件" }));
    await waitFor(() => expect(writeFile).toHaveBeenCalledTimes(1));
  });
});

describe("引用标签", () => {
  it("连续几条引用同样的内容时只在第一条显示，引用变了再显示", async () => {
    const ref = (label: string): ContextItem => ({
      id: label,
      type: "file",
      label,
      data: { path: `/ws/${label}`, content: "x" },
    });
    const { container } = render(<UnifiedChatView />);
    act(() => useAIStore.setState({ contexts: [ref("a.ts")] }));
    await send("一");
    await answer("答一");
    await send("二");
    await answer("答二");
    act(() => useAIStore.setState({ contexts: [ref("a.ts"), ref("b.ts")] }));
    await send("三");
    await answer("答三");
    const shown = [...container.querySelectorAll(".unified-msg-user")].map((el) =>
      [...el.querySelectorAll(".unified-msg-ref")].map((tag) => tag.textContent),
    );
    expect(shown).toEqual([["a.ts"], [], ["a.ts", "b.ts"]]);
  });
});
