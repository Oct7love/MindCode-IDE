import { manualBridge } from "../approvalFixture";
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

import { agentToolService } from "../../../renderer/services/agentToolService";
import { choices, useFixtureProviders } from "../providerFixture";
beforeEach(() => {
  agentToolService.getCheckpoints().forEach((cp) => agentToolService.confirmCheckpoint(cp.id));
  useFixtureProviders();
  vi.useFakeTimers({ toFake: ["performance"] });
  requests = [];
  writeFile.mockReset().mockResolvedValue({ success: true });
  execute.mockReset().mockResolvedValue({ success: true, data: { stdout: "" } });
  // jsdom 没有实现滚动
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal("mindcode", {
    agentApproval: manualBridge(),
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

describe("任务交接", () => {
  const tasks = [
    { id: "one", label: "补测试", files: ["a.ts"] },
    { id: "two", label: "调整编码", dependsOn: ["one"] },
    { id: "three", label: "更新文档" },
  ];
  async function plan(): Promise<void> {
    useAIStore.getState().setMode("plan");
    render(<UnifiedChatView />);
    await send("给个计划");
    await answer(JSON.stringify({ title: "导出", tasks }));
  }
  it("只发选中任务，保留草稿，阻止遗漏依赖和重复提交", async () => {
    await plan();
    const draft = screen.getByLabelText("给 AI 的消息");
    fireEvent.change(draft, { target: { value: "尚未发送的草稿" } });
    act(() =>
      useAIStore.getState().addContext({
        id: "other",
        type: "file",
        label: "其它引用",
        data: { path: "/ws/other", content: "未选择的引用" },
      }),
    );
    fireEvent.click(screen.getByLabelText(/选择任务 2/));
    const prepare = screen.getByRole("button", { name: "交给 Agent" });
    expect((prepare as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/选择任务 1/));
    fireEvent.click(prepare);
    fireEvent.keyDown(draft, { key: "Enter" });
    expect(requests).toHaveLength(1);
    fireEvent.click(screen.getByText("取消交接"));
    expect(useAIStore.getState().mode).toBe("plan");
    fireEvent.click(prepare);
    const run = screen.getByRole("button", { name: "发送选中任务" });
    fireEvent.click(run);
    fireEvent.click(run);
    await waitFor(() => expect(requests).toHaveLength(2));
    const content = requests[1].messages.at(-1)!.content;
    expect(content).toContain("补测试");
    expect(content).toContain("调整编码");
    expect(content).not.toMatch(/更新文档|尚未发送|未选择的引用/);
    expect((draft as HTMLTextAreaElement).value).toBe("尚未发送的草稿");
    expect(useAIStore.getState().contexts).toHaveLength(1);
    await answer("已收到");
  });
  it("只保留最新一份有效计划可选，异常响应不覆盖旧卡", async () => {
    await plan();
    fireEvent.click(screen.getByLabelText(/选择任务 1/));
    await send("改一下");
    await answer('{"tasks":[');
    expect(screen.getByText(/计划更新未完成/)).toBeTruthy();
    await send("再改一次");
    await answer(JSON.stringify({ title: "新计划", tasks: tasks.slice(0, 1) }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText("只读")).toBeTruthy();
  });
  it("改变勾选时作废旧交接，切换项目后阻止已有摘要发送", async () => {
    await plan();
    fireEvent.click(screen.getByLabelText(/选择任务 1/));
    fireEvent.click(screen.getByText("交给 Agent"));
    fireEvent.click(screen.getByLabelText(/选择任务 3/));
    expect(screen.queryByText("发送选中任务")).toBeNull();
    fireEvent.click(screen.getByText("交给 Agent"));
    act(() => useFileStore.setState({ workspaceRoot: "/other" }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "发送选中任务" }).disabled).toBe(
      true,
    );
    expect(requests).toHaveLength(1);
  });
  it("切到另一账号不允许从原来源交接", async () => {
    await plan();
    const ai = useAIStore.getState();
    act(() =>
      useAIStore.setState({
        modelByMode: {
          ...ai.modelByMode,
          agent: choices.find((m) => m.providerId === "openai")!.id,
        },
      }),
    );
    fireEvent.click(screen.getByLabelText(/选择任务 1/));
    fireEvent.click(screen.getByRole("button", { name: "交给 Agent" }));
    expect(screen.queryByText("发送选中任务")).toBeNull();
    expect(requests).toHaveLength(1);
  });
});
