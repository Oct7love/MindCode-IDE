import { manualBridge } from "../approvalFixture";
/** 回复属于发起它的那个对话：生成中切换、新建、删除对话，都不能写进别的对话 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useChatEngine } from "../../../renderer/components/AIPanel/hooks/useChatEngine";
import { useAIStore, useFileStore, type Message } from "../../../renderer/stores";
import type { ChatMessage } from "../../../shared/types/ai";

interface Callbacks {
  onToken: (t: string) => void;
  onToolCall: (c: unknown[]) => void;
  onComplete: (t: string) => void;
  onError: (e: string) => void;
}
interface Stream {
  messages: ChatMessage[];
  cb: Callbacks;
  cancel: ReturnType<typeof vi.fn>;
}
let streams: Stream[] = [];
const readFile = vi.fn();
const onPendingConfirm = vi.fn();

const open = (cb: Callbacks, messages: ChatMessage[] = []): (() => void) => {
  const cancel = vi.fn();
  streams.push({ cb, cancel, messages });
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
    agentApproval: manualBridge(),
    ai: {
      chatStream: (_m: string, msgs: ChatMessage[], cb: Callbacks) => open(cb, msgs),
      chatStreamWithTools: (_m: string, msgs: ChatMessage[], _t: unknown, cb: Callbacks) =>
        open(cb, msgs),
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
])("生成中的错误与对话切换（%s）", (_name, tools) => {
  it("发送图片时保留文本并剥离 data URL 前缀", async () => {
    const hook = setup(tools);
    act(
      () =>
        void hook.result.current.handleSend("看图", [
          {
            id: "img",
            name: "demo.png",
            mimeType: "image/png",
            size: 3,
            data: "data:image/png;base64,YWJj",
          },
        ]),
    );
    await waitFor(() =>
      expect(streams[0]?.messages.at(-1)).toEqual({
        role: "user",
        content: "看图",
        images: [{ mimeType: "image/png", data: "YWJj" }],
      }),
    );
  });

  it("重试仅发一次原问题，不重复提交失败的正文或当前草稿", async () => {
    const hook = setup(tools);
    await send(hook, "重发原问题");
    await act(async () => {
      streams[0].cb.onToken("错误前的半句");
      streams[0].cb.onError("网络断开");
    });
    const id = last("A").id;
    act(() => hook.result.current.handleRetry!(id));
    await waitFor(() => expect(streams).toHaveLength(2));
    expect(streams[1].messages.filter((m) => m.content === "重发原问题")).toHaveLength(1);
    expect(streams[1].messages.some((m) => m.content.includes("错误前的半句"))).toBe(false);
  });
  it("中途报错时保留前文并单独记录错误", async () => {
    const hook = setup(tools);
    await send(hook, "你好");
    await act(async () => {
      streams[0].cb.onToken("收到的半截正文");
      streams[0].cb.onError("连接中断");
    });
    await waitFor(() =>
      expect(last("A")).toMatchObject({
        content: "收到的半截正文",
        isError: true,
        streamError: expect.stringContaining("连接中断"),
      }),
    );
  });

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

describe("哪些调用能执行", () => {
  const ask = (name: string, args: object): Promise<void> =>
    act(async () => {
      streams[0].cb.onToolCall([{ id: "t1", name, arguments: args }]);
      streams[0].cb.onComplete("");
    });
  const execute = vi.fn();
  const writeFile = vi.fn();
  beforeEach(() => {
    execute.mockReset().mockResolvedValue({ success: true, data: { stdout: "" } });
    writeFile.mockReset().mockResolvedValue({ success: true });
    Object.assign(window.mindcode, { terminal: { execute }, fs: { readFile, writeFile } });
  });

  it.each([
    ["chat", "workspace_writeFile", { path: "a.ts", content: "x" }],
    ["chat", "terminal_execute", { command: "rm -r src" }],
    ["plan", "workspace_writeFile", { path: "a.ts", content: "x" }],
    ["plan", "terminal_execute", { command: "rm -r src" }],
  ] as const)("%s 模式没有给出 %s：模型硬要用也不执行，把原因告诉它", async (mode, name, args) => {
    useAIStore.setState({ mode });
    const hook = setup(true);
    await send(hook, "看看这个项目");
    await ask(name, args);
    await waitFor(() => expect(streams).toHaveLength(2));
    expect(writeFile).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(last("A").toolCalls?.[0]).toMatchObject({ status: "failed" });
    // 给人看的说法，不露出内部的工具名
    expect(last("A").toolCalls?.[0].error).toMatch(/^当前模式不能使用“(写入文件|终端)”$/);
  });

  it.each(["agent", "debug"] as const)("%s 模式执行命令前先问用户", async (mode) => {
    useAIStore.setState({ mode });
    const hook = setup(true);
    await send(hook, "跑一下测试");
    await ask("terminal_execute", { command: "npm test" });
    await waitFor(() => expect(onPendingConfirm).toHaveBeenCalledTimes(1));
    expect(execute).not.toHaveBeenCalled();
    await act(async () => onPendingConfirm.mock.calls[0][0].resolve(true));
    await waitFor(() => expect(execute).toHaveBeenCalledWith("npm test", "/ws"));
  });

  it("等待确认时打开了另一个项目：不执行，否则会写进新项目里", async () => {
    useAIStore.setState({ mode: "agent" });
    const hook = setup(true);
    await send(hook, "改一下");
    await ask("workspace_writeFile", { path: "a.ts", content: "x" });
    await waitFor(() => expect(onPendingConfirm).toHaveBeenCalledTimes(1));
    act(() => useFileStore.setState({ workspaceRoot: "/other" }));
    expect(onPendingConfirm).toHaveBeenLastCalledWith(null);
    await act(async () => onPendingConfirm.mock.calls[0][0].resolve(true));
    expect(writeFile).not.toHaveBeenCalled();
    expect(last("A").toolCalls?.[0]).toMatchObject({ status: "failed", error: "已停止" });
    expect(streams).toHaveLength(1);
    expect(useAIStore.getState().isLoading).toBe(false);
  });

  it("不用工具的普通回答不受换项目影响", async () => {
    const hook = setup(false);
    await send(hook, "解释一下闭包");
    act(() => useFileStore.setState({ workspaceRoot: "/other" }));
    await act(async () => {
      streams[0].cb.onToken("答案");
      streams[0].cb.onComplete("答案");
    });
    expect(last("A").content).toBe("答案");
  });
});

describe("多轮工具调用", () => {
  /** 第 i 个请求：先说一段话，再要求调用一个工具，然后结束这一轮 */
  const round = (i: number, text: string, id: string, path: string): Promise<void> =>
    act(async () => {
      streams[i].cb.onToken(text);
      streams[i].cb.onToolCall([{ id, name: "workspace_readFile", arguments: { path } }]);
      streams[i].cb.onComplete("");
    });
  const nextRequest = (count: number): Promise<void> =>
    waitFor(() => expect(streams).toHaveLength(count));

  it("每一轮的调用都留着；调用前说的话跟着那一步，正文只是最后一轮的", async () => {
    const hook = setup(true);
    await send(hook, "怎么排序的");
    await round(0, "先读文件。", "t1", "a.ts");
    await nextRequest(2);
    await round(1, "再看调用它的地方。", "t2", "b.ts");
    await nextRequest(3);
    await act(async () => {
      streams[2].cb.onToken("结论");
      streams[2].cb.onComplete("");
    });
    expect(last("A").content).toBe("结论");
    expect(last("A").toolCalls).toMatchObject([
      { id: "t1", args: { path: "a.ts" }, note: "先读文件。", status: "success" },
      { id: "t2", args: { path: "b.ts" }, note: "再看调用它的地方。", status: "success" },
    ]);
  });

  it("每一轮的思考都留着，收到就存，不等界面刷新", async () => {
    const hook = setup(true);
    await send(hook, "问");
    await round(0, "<thinking>先想一</thinking>", "t1", "a.ts");
    await nextRequest(2);
    await act(async () => {
      streams[1].cb.onToken("<thinking>再想二</thinking>答案");
      streams[1].cb.onComplete("");
    });
    expect(last("A")).toMatchObject({ content: "答案", thinkingContent: "先想一\n\n再想二" });
    expect(last("A").toolCalls?.[0].note).toBeUndefined();
  });

  it("模型忘了写结束标签时，回答仍然在正文里", async () => {
    const hook = setup(true);
    await send(hook, "问");
    await act(async () => {
      streams[0].cb.onToken("<thinking>\n先想想\n\n答案是 42。");
      streams[0].cb.onComplete("");
    });
    expect(last("A").content).toContain("答案是 42。");
    expect(last("A").thinkingContent).toBeUndefined();
  });

  it("想到一半就去调用工具：没写完的那段仍是思考，不当成对用户说的话", async () => {
    const hook = setup(true);
    await send(hook, "问");
    await round(0, "<thinking>要先看文件", "t1", "a.ts");
    await nextRequest(2);
    expect(last("A").thinkingContent).toBe("要先看文件");
    expect(last("A").toolCalls?.[0].note).toBeUndefined();
  });

  it("边收边显示：思考和正文分开；代码里提到标签时后面的话照常显示", async () => {
    const hook = setup(true);
    await send(hook, "问");
    const shown = (): object => {
      const { streamingText, thinkingText, isThinking } = useAIStore.getState();
      return { streamingText, thinkingText, isThinking };
    };
    act(() => streams[0].cb.onToken("<thinking>想"));
    await waitFor(() =>
      expect(shown()).toEqual({ streamingText: "", thinkingText: "想", isThinking: true }),
    );
    act(() => streams[0].cb.onToken("好了</thinking>用 `<thinking>` 标签"));
    await waitFor(() =>
      expect(shown()).toEqual({
        streamingText: "用 `<thinking>` 标签",
        thinkingText: "想好了",
        isThinking: false,
      }),
    );
  });

  it("供应商每一轮都用同一个调用 id 时，各步的状态互不影响", async () => {
    const hook = setup(true);
    await send(hook, "问");
    await round(0, "", "call_0", "a.ts");
    await nextRequest(2);
    readFile.mockResolvedValue({ success: false, error: "没有这个文件" });
    await round(1, "", "call_0", "b.ts");
    await nextRequest(3);
    expect(last("A").toolCalls?.map((c) => c.status)).toEqual(["success", "failed"]);
    expect(new Set(last("A").toolCalls?.map((c) => c.id)).size).toBe(2);
  });

  it("供应商每次请求都从头编号：第二条回复里的结果记在第二条上，不改动第一条", async () => {
    const hook = setup(true);
    await send(hook, "读 a");
    await round(0, "", "call_0", "a.ts");
    await nextRequest(2);
    await act(async () => streams[1].cb.onComplete(""));
    const first = last("A");
    readFile.mockResolvedValue({ success: false, error: "没有这个文件" });
    await send(hook, "读 b");
    await round(2, "", "call_0", "b.ts");
    await nextRequest(4);
    expect(last("A").toolCalls).toMatchObject([{ args: { path: "b.ts" }, status: "failed" }]);
    expect(messagesOf("A").find((m) => m.id === first.id)?.toolCalls).toEqual(first.toolCalls);
  });

  it("同一轮里两个调用用了同一个 id 也要分开：确认的是哪个，放行的就是哪个", async () => {
    useAIStore.setState({ mode: "agent" });
    const execute = vi.fn(async () => ({ success: true, data: { stdout: "" } }));
    Object.assign(window.mindcode, { terminal: { execute } });
    const hook = setup(true);
    await send(hook, "跑两个命令");
    const run = (command: string): object => ({
      id: "call_0",
      name: "terminal_execute",
      arguments: { command },
    });
    await act(async () => {
      streams[0].cb.onToolCall([run("rm -r dist"), run("ls")]);
      streams[0].cb.onComplete("");
    });
    await waitFor(() => expect(onPendingConfirm).toHaveBeenCalledTimes(1));
    const [first, second] = last("A").toolCalls ?? [];
    expect(first.id).not.toBe(second.id);
    const asked = onPendingConfirm.mock.calls[0][0];
    expect(asked.call).toMatchObject({ id: first.id, args: { command: "rm -r dist" } });
    await act(async () => asked.resolve(false));
    await waitFor(() => expect(onPendingConfirm).toHaveBeenCalledTimes(2));
    expect(onPendingConfirm.mock.calls[1][0].call.id).toBe(second.id);
    expect(execute).not.toHaveBeenCalled();
    expect(last("A").toolCalls?.map((c) => c.status)).toEqual(["failed", "pending"]);
  });

  it("达到次数上限时说明情况；恰好在最后一次给出答案时不覆盖答案", async () => {
    let calls = 0;
    const respond = (answerAt: number) => (_m: string, _x: unknown, _t: unknown, cb: Callbacks) => {
      calls++;
      const n = calls;
      queueMicrotask(() => {
        if (n === answerAt) cb.onToken("终于有答案了");
        else {
          const args = { path: `${n}.ts` };
          cb.onToolCall([{ id: `t${n}`, name: "workspace_readFile", arguments: args }]);
        }
        cb.onComplete("");
      });
      return () => undefined;
    };
    const run = async (answerAt: number): Promise<void> => {
      calls = 0;
      window.mindcode.ai.chatStreamWithTools = respond(answerAt) as never;
      const hook = setup(true);
      act(() => void hook.result.current.handleSend("一直查"));
      await waitFor(() => expect(useAIStore.getState().isLoading).toBe(true));
      await waitFor(() => expect(useAIStore.getState().isLoading).toBe(false), { timeout: 5000 });
      hook.unmount();
    };
    await run(-1);
    expect(calls).toBe(50);
    expect(last("A").content).toContain("已达上限（50 次）");
    expect(last("A").toolCalls).toHaveLength(50);
    await run(50);
    expect(last("A").content).toBe("终于有答案了");
  });
});

describe("结构化思考模式", () => {
  it("中断时只保留已解析的正文，不展示原始 JSON", async () => {
    useAIStore.setState({ useThinkingUIMode: true });
    const hook = setup(false);
    await send(hook, "问");
    await act(async () => {
      streams[0].cb.onToken('{"thought_summary":[],"final_answer":"部分正文');
      streams[0].cb.onError("连接中断");
    });
    expect(last("A")).toMatchObject({
      content: "部分正文",
      isError: true,
      streamError: "连接中断",
    });
  });

  it("分几次收到的内容合起来解析：过程中显示已有的部分，收完后正文是最终答案", async () => {
    useAIStore.setState({ useThinkingUIMode: true });
    const hook = setup(false);
    await send(hook, "问");
    const reply = JSON.stringify({
      ui: { title: "Done", mode: "done", model: "m", language: "zh", time_ms: 1 },
      thought_summary: ["先看题目"],
      trace: [],
      final_answer: "答案是 42。",
    });
    const cut = reply.indexOf("42");
    act(() => streams[0].cb.onToken(reply.slice(0, cut)));
    expect(useAIStore.getState().thinkingUIData?.final_answer).toBe("答案是 ");
    await act(async () => {
      streams[0].cb.onToken(reply.slice(cut));
      streams[0].cb.onComplete(reply);
    });
    expect(last("A").content).toBe("答案是 42。");
    expect(last("A").thinkingUI?.thought_summary).toEqual(["先看题目"]);
  });
});

describe("发给模型的历史", () => {
  it("这次的问题只发一遍：普通发送、带工具、排队的都一样", async () => {
    const sent: { role: string; content: string }[][] = [];
    const record = (messages: never, cb: Callbacks): (() => void) => {
      sent.push(messages);
      return open(cb);
    };
    Object.assign(window.mindcode.ai, {
      chatStream: (_m: string, messages: never, cb: Callbacks) => record(messages, cb),
      chatStreamWithTools: (_m: string, messages: never, _t: unknown, cb: Callbacks) =>
        record(messages, cb),
    });
    const times = (question: string): number =>
      sent.at(-1)!.filter((m) => m.role === "user" && m.content.includes(question)).length;

    const hook = setup(true);
    await send(hook, "带工具的问题");
    expect(times("带工具的问题")).toBe(1);
    act(() => void hook.result.current.handleSend("排队的问题"));
    await act(async () => streams[0].cb.onComplete(""));
    await waitFor(() => expect(sent).toHaveLength(2), { timeout: 2000 });
    expect(times("排队的问题")).toBe(1);
    expect(times("带工具的问题")).toBe(1);
    hook.unmount();

    act(() => useAIStore.setState({ isLoading: false }));
    await send(setup(false), "普通的问题");
    expect(times("普通的问题")).toBe(1);
  });

  it("历史从用户的第一句话开始：新对话开头的问候是界面自己写的，不发给模型", async () => {
    const sent: { role: string; content: string }[][] = [];
    window.mindcode.ai.chatStream = ((_m: string, messages: never, cb: Callbacks) => {
      sent.push(messages);
      return open(cb);
    }) as never;
    act(() => void useAIStore.getState().createConversation());
    const hook = setup(false);
    await send(hook, "第一个问题");
    expect(sent[0].map((m) => m.role)).toEqual(["system", "user"]);
    expect(sent[0][1].content).toBe("第一个问题");
  });

  it("换过模型以后，旧回答里的“我是某某”不发；问身份时连以前问身份的话也不发", async () => {
    const sent: { role: string; content: string }[][] = [];
    window.mindcode.ai.chatStream = ((_m: string, messages: never, cb: Callbacks) => {
      sent.push(messages);
      return open(cb);
    }) as never;
    const said = (role: "user" | "assistant", content: string): Message => ({
      id: content,
      role,
      content,
      timestamp: new Date(),
    });
    const history = [
      said("user", "你是什么模型"),
      said("assistant", "我是 GPT-4，由 OpenAI 开发的模型。"),
      said("user", "闭包是什么"),
      said("assistant", "闭包是函数和它能访问的变量。"),
    ];
    const ask = async (question: string): Promise<string[]> => {
      useAIStore.setState((s) => ({
        isLoading: false,
        conversations: s.conversations.map((c) => (c.id === "A" ? { ...c, messages: history } : c)),
      }));
      const hook = setup(false);
      await send(hook, question);
      hook.unmount();
      return sent
        .at(-1)!
        .slice(1, -1)
        .map((m) => m.content);
    };
    expect(await ask("举个例子")).toEqual(
      [history[0], history[2], history[3]].map((m) => m.content),
    );
    expect((await ask("你是什么模型")).filter((text) => /模型/.test(text))).toEqual([]);
  });

  it("正文为空的旧回复不发：供应商会拒收空消息，整个对话就再也发不出去", async () => {
    const sent: { role: string; content: string }[][] = [];
    window.mindcode.ai.chatStream = ((_m: string, messages: never, cb: Callbacks) => {
      sent.push(messages);
      return open(cb);
    }) as never;
    const silent: Message = { id: "x", role: "assistant", content: "", timestamp: new Date() };
    useAIStore.setState((s) => ({
      conversations: s.conversations.map((c) =>
        c.id === "A" ? { ...c, messages: [...c.messages, silent] } : c,
      ),
    }));
    const hook = setup(false);
    await send(hook, "继续");
    // 排队的消息走的是另一处发送代码
    act(() => void hook.result.current.handleSend("排队的"));
    await act(async () => streams[0].cb.onComplete(""));
    await waitFor(() => expect(sent).toHaveLength(2), { timeout: 2000 });
    for (const messages of sent) {
      expect(messages.map((m) => m.content)).toContain("A 的旧回答");
      expect(messages.filter((m) => m.content.trim() === "")).toEqual([]);
    }
  });
});

describe("按停止", () => {
  it("思考到一半：思考过程留着，标明已停止", async () => {
    const hook = setup(false);
    await send(hook, "问");
    act(() => streams[0].cb.onToken("<thinking>想到一半"));
    act(() => hook.result.current.handleStop());
    expect(last("A")).toMatchObject({ content: "[已停止]", thinkingContent: "想到一半" });
    expect(useAIStore.getState().thinkingText).toBe("");
    expect(useAIStore.getState().isThinking).toBe(false);
  });

  it("还没收到任何内容：也标明已停止，不留一条空回复", async () => {
    const hook = setup(true);
    await send(hook, "问");
    act(() => hook.result.current.handleStop());
    expect(last("A").content).toBe("[已停止]");
    expect(streams[0].cancel).toHaveBeenCalled();
  });

  it("等待确认时：不执行，标成已停止，确认卡片关闭，不再请求模型", async () => {
    useAIStore.setState({ mode: "agent" });
    const hook = setup(true);
    await send(hook, "写文件");
    const args = { path: "a.ts", content: "x" };
    await act(async () => {
      streams[0].cb.onToolCall([{ id: "t1", name: "workspace_writeFile", arguments: args }]);
      streams[0].cb.onComplete("");
    });
    await waitFor(() => expect(onPendingConfirm).toHaveBeenCalled());
    await act(async () => hook.result.current.handleStop());
    expect(onPendingConfirm).toHaveBeenLastCalledWith(null);
    expect(last("A").toolCalls?.[0]).toMatchObject({ status: "failed", error: "已停止" });
    expect(readFile).not.toHaveBeenCalled();
    expect(streams).toHaveLength(1);
    expect(useAIStore.getState().isLoading).toBe(false);
  });

  it("工具执行到一半：没开始的调用标成已停止，正在执行的照常记下结果，不再请求模型", async () => {
    const hook = setup(true);
    let finish: (v: unknown) => void = () => {};
    readFile.mockImplementation(() => new Promise((r) => (finish = r)));
    await send(hook, "问");
    await act(async () => {
      streams[0].cb.onToken("读两个文件。");
      streams[0].cb.onToolCall([
        { id: "t1", name: "workspace_readFile", arguments: { path: "a.ts" } },
        { id: "t2", name: "workspace_readFile", arguments: { path: "b.ts" } },
      ]);
      streams[0].cb.onComplete("");
    });
    await waitFor(() => expect(readFile).toHaveBeenCalled());
    act(() => hook.result.current.handleStop());
    await act(async () => finish({ success: true, data: "内容" }));
    expect(last("A").toolCalls).toMatchObject([
      { id: "t1", status: "success" },
      { id: "t2", status: "failed", error: "已停止" },
    ]);
    // 调用前说的话已经跟着那一步，不在正文里再出现一次
    expect(last("A").content).toBe("[已停止]");
    expect(streams).toHaveLength(1);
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

describe("排队和重试时的供应商", () => {
  it("回车入队时固定来源和模式，切换后重试仍沿用原请求目标", async () => {
    const { useFixtureProviders, choices } = await import("../providerFixture");
    const { useProviderStore } = await import("../../../renderer/stores/useProviderStore");
    const state = useAIStore.getState();
    const targets: string[] = [];
    Object.assign(window.mindcode.ai, {
      chatStream: (target: string, msgs: ChatMessage[], cb: Callbacks): (() => void) => {
        targets.push(target);
        return open(cb, msgs);
      },
    });
    useFixtureProviders();
    const hook = setup(false);
    try {
      await send(hook, "问题一");
      act(() => {
        useAIStore.getState().setMode("plan");
        useAIStore.getState().setModel(choices[4].id);
      });
      act(() => void hook.result.current.handleSend("问题二"));
      act(() => useAIStore.getState().setMode("chat"));
      await act(async () => streams[0].cb.onComplete("第一条"));
      await waitFor(() => expect(streams).toHaveLength(2));
      expect(last("A").mode).toBe("plan");
      await act(async () => streams[1].cb.onError("网络错误"));
      act(() => hook.result.current.handleRetry!(last("A").id));
      await waitFor(() => expect(streams).toHaveLength(3));
      expect(targets).toEqual([choices[2].id, choices[4].id, choices[4].id]);
    } finally {
      hook.unmount();
      useProviderStore.setState(useProviderStore.getInitialState());
      useAIStore.setState(state);
    }
  });
});

describe("Plan 完成路径", () => {
  const answer = JSON.stringify({
    title: "导出",
    goal: "兼容",
    tasks: Array.from({ length: 6 }, (_, i) => ({
      id: "t" + i,
      label: "步骤" + i,
      files: ["src/" + i + ".ts"],
      acceptance: "通过" + i,
      dependsOn: i ? ["t0"] : [],
    })),
  });
  it.each(["普通", "结构化", "工具", "读取后"])("%s 只在最终回复生成完整计划", async (path) => {
    useAIStore.setState({ mode: "plan", useThinkingUIMode: path === "结构化" });
    const hook = setup(path === "工具" || path === "读取后");
    await send(hook, "列出计划");
    if (path === "读取后") {
      await act(async () => {
        streams[0].cb.onToolCall([
          { id: "read", name: "workspace_readFile", arguments: { path: "a.ts" } },
        ]);
        streams[0].cb.onComplete("先读代码");
      });
      await waitFor(() => expect(streams.length).toBe(2));
      expect(last("A").plan).toBeUndefined();
    }
    await act(async () => {
      streams.at(-1)!.cb.onToken(answer);
      streams.at(-1)!.cb.onComplete(answer);
    });
    expect(last("A").plan?.tasks).toHaveLength(6);
    expect(last("A").plan?.tasks[5]).toMatchObject({
      files: ["src/5.ts"],
      dependsOn: ["t0"],
      acceptance: "通过5",
    });
    expect(last("B").plan).toBeUndefined();
  });
});
