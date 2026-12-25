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
const askToWrite = (): Promise<void> =>
  act(async () => {
    const args = { path: "src/a.ts", content: "new\n" };
    const { cb } = requests[requests.length - 1];
    cb.onToolCall([{ id: "w1", name: "workspace_writeFile", arguments: args }]);
    cb.onComplete("");
  });

beforeEach(() => {
  requests = [];
  writeFile.mockReset().mockResolvedValue({ success: true });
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
  vi.unstubAllGlobals();
});

describe("写文件", () => {
  it("确认卡片出现在对话流里，允许之前不写盘，允许之后才写，写完显示已应用", async () => {
    const { container } = render(<UnifiedChatView />);
    await send("改一下");
    await askToWrite();
    const card = await screen.findByRole("group", { name: "请求写入文件" });
    expect(container.querySelector(".unified-messages")?.contains(card)).toBe(true);
    expect(container.querySelector(".unified-loading-wrapper")).toBeNull();
    expect(writeFile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "允许写入" }));
    await waitFor(() => expect(writeFile).toHaveBeenCalledWith("/ws/src/a.ts", "new\n"));
    expect(await screen.findByText("已应用")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "请求写入文件" })).toBeNull();
  });

  it("拒绝之后不写盘，把结果告诉模型，由它接着回答", async () => {
    render(<UnifiedChatView />);
    await send("改一下");
    await askToWrite();
    await screen.findByRole("group", { name: "请求写入文件" });
    fireEvent.click(screen.getByRole("button", { name: "拒绝" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1].messages.at(-1)).toMatchObject({ role: "tool" });
    expect(requests[1].messages.at(-1)?.content).toContain("用户取消");
    await answer("好，不改了。");
    expect(writeFile).not.toHaveBeenCalled();
    expect(screen.getByText("已拒绝")).toBeTruthy();
    expect(screen.getByText("好，不改了。")).toBeTruthy();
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
