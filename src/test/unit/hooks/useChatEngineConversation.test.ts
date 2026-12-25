/** 回复属于发起它的那个对话：生成中切换、新建、删除对话，都不能写进别的对话 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useChatEngine } from "../../../renderer/components/AIPanel/hooks/useChatEngine";
import { useAIStore, useFileStore, type Message } from "../../../renderer/stores";

interface Callbacks {
  onToken: (t: string) => void;
  onToolCall: (c: unknown[]) => void;
  onComplete: (t: string) => void;
  onError: (e: string) => void;
}
interface Stream {
  cb: Callbacks;
  cancel: ReturnType<typeof vi.fn>;
}
let streams: Stream[] = [];
const readFile = vi.fn();
const onPendingConfirm = vi.fn();

const open = (cb: Callbacks): (() => void) => {
  const cancel = vi.fn();
  streams.push({ cb, cancel });
  return cancel;
};

const old = (id: string, answer: string): Message[] => [
  { id: `${id}-u`, role: "user", content: "问题", timestamp: new Date() },
  { id: `${id}-a`, role: "assistant", content: answer, timestamp: new Date() },
];
const messagesOf = (id: string): Message[] =>
  useAIStore.getState().conversations.find((c) => c.id === id)?.messages ?? [];
const last = (id: string): Message => messagesOf(id).at(-1) as Message;

function setup(tools: boolean) {
  useFileStore.setState({ workspaceRoot: tools ? "/ws" : null });
  return renderHook(() => useChatEngine({ onPendingConfirm }));
}
const send = async (hook: ReturnType<typeof setup>, text: string): Promise<void> => {
  const before = streams.length;
  act(() => void hook.result.current.handleSend(text));
  await waitFor(() => expect(streams.length).toBe(before + 1));
};

beforeEach(() => {
  streams = [];
  readFile.mockReset().mockResolvedValue({ success: true, data: "内容" });
  onPendingConfirm.mockReset();
  vi.stubGlobal("mindcode", {
    ai: {
      chatStream: (_m: string, _msgs: unknown, cb: Callbacks) => open(cb),
      chatStreamWithTools: (_m: string, _msgs: unknown, _t: unknown, cb: Callbacks) => open(cb),
    },
    fs: { readFile },
  });
  useAIStore.setState({
    mode: "chat",
    conversations: [
      { id: "A", title: "A", messages: old("A", "A 的旧回答"), createdAt: "", model: "m" },
      { id: "B", title: "B", messages: old("B", "B 的旧回答"), createdAt: "", model: "m" },
    ],
    activeConversationId: "A",
    isLoading: false,
    contexts: [],
    messageQueue: [],
    streamingText: "",
    thinkingText: "",
    useThinkingUIMode: false,
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe.each([
  ["带工具", true],
  ["普通对话", false],
])("生成中切换对话（%s）", (_name, tools) => {
  it("停掉旧请求；迟到的结果不写进新对话，半截回复留在原对话", async () => {
    const hook = setup(tools);
    await send(hook, "你好");
    act(() => streams[0].cb.onToken("写到一半"));
    act(() => useAIStore.getState().switchConversation("B"));
    expect(streams[0].cancel).toHaveBeenCalled();
    await act(async () => streams[0].cb.onComplete("完整回复"));
    await act(async () => streams[0].cb.onError("迟到的报错"));
    expect(messagesOf("B")).toHaveLength(2);
    expect(last("B").content).toBe("B 的旧回答");
    expect(last("A").content).toBe("写到一半\n\n[已停止]");
  });

  it("旧请求的收尾不影响新对话里正在生成的回复", async () => {
    const hook = setup(tools);
    await send(hook, "第一条");
    act(() => useAIStore.getState().switchConversation("B"));
    await send(hook, "第二条");
    await act(async () => streams[0].cb.onComplete("旧的"));
    expect(useAIStore.getState().isLoading).toBe(true);
    await act(async () => {
      streams[1].cb.onToken("新的");
      streams[1].cb.onComplete("新的");
    });
    expect(last("B").content).toBe("新的");
    expect(useAIStore.getState().isLoading).toBe(false);
  });

  it("切换时还在排队的消息留在原对话，不会发到新对话", async () => {
    const hook = setup(tools);
    await send(hook, "第一条");
    act(() => void hook.result.current.handleSend("排队的"));
    act(() => useAIStore.getState().switchConversation("B"));
    expect(useAIStore.getState().messageQueue).toHaveLength(0);
    expect(last("A")).toMatchObject({ role: "user", content: "排队的" });
    expect(messagesOf("B")).toHaveLength(2);
  });
});

describe("工具调用", () => {
  const call = (name: string, args: object): unknown[] => [{ id: "t1", name, arguments: args }];

  it("工具执行期间切走：不再继续请求模型，工具结果记在原对话", async () => {
    const hook = setup(true);
    let finish: (v: unknown) => void = () => {};
    readFile.mockImplementation(() => new Promise((r) => (finish = r)));
    await send(hook, "读文件");
    await act(async () => {
      streams[0].cb.onToolCall(call("workspace_readFile", { path: "a.ts" }));
      streams[0].cb.onComplete("");
    });
    await waitFor(() => expect(readFile).toHaveBeenCalled());
    act(() => useAIStore.getState().switchConversation("B"));
    await act(async () => finish({ success: true, data: "内容" }));
    expect(streams).toHaveLength(1);
    expect(last("A").toolCalls?.[0].status).toBe("success");
    expect(messagesOf("B")).toHaveLength(2);
  });

  it("等待确认时切走：确认框关闭，工具不执行，标记为失败", async () => {
    useAIStore.setState({ mode: "agent" });
    const hook = setup(true);
    await send(hook, "写文件");
    await act(async () => {
      streams[0].cb.onToolCall(call("workspace_writeFile", { path: "a.ts", content: "x" }));
      streams[0].cb.onComplete("");
    });
    await waitFor(() => expect(onPendingConfirm).toHaveBeenCalled());
    await act(async () => useAIStore.getState().switchConversation("B"));
    expect(onPendingConfirm).toHaveBeenLastCalledWith(null);
    expect(last("A").toolCalls?.[0].status).toBe("failed");
    expect(streams).toHaveLength(1);
    expect(last("B").content).toBe("B 的旧回答");
  });
});

it("生成中删除当前对话：停止生成，不碰剩下的对话，也不会一直显示生成中", async () => {
  const hook = setup(true);
  await send(hook, "你好");
  act(() => useAIStore.getState().deleteConversation("A"));
  await act(async () => streams[0].cb.onComplete("迟到"));
  expect(last("B").content).toBe("B 的旧回答");
  expect(useAIStore.getState().isLoading).toBe(false);
});

it("按停止后立刻发新消息：旧请求不会复活或覆盖新回复", async () => {
  const hook = setup(true);
  await send(hook, "第一条");
  act(() => streams[0].cb.onToken("一半"));
  await waitFor(() => expect(hook.result.current.streamingText).toBe("一半"));
  act(() => hook.result.current.handleStop());
  await send(hook, "第二条");
  await act(async () => streams[0].cb.onComplete("旧的完整回复"));
  await act(async () => streams[1].cb.onComplete(""));
  expect(messagesOf("A").map((m) => m.content)).toContain("一半\n\n[已停止]");
  expect(messagesOf("A").map((m) => m.content)).not.toContain("旧的完整回复");
  expect(useAIStore.getState().isLoading).toBe(false);
});
