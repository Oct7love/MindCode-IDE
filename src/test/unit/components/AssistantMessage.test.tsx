import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AssistantMessage } from "../../../renderer/components/AIPanel/AssistantMessage";
import { getPlatform } from "../../../renderer/utils/platform";
import { iconGlyphs } from "../styles/css-helpers";

vi.mock("../../../renderer/components/MarkdownRenderer", () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <div data-testid="md">{content}</div>,
  highlightCode: (code: string) => [code],
  getLanguageFromPath: () => "text",
}));

const copy = vi.hoisted(() => ({
  copyMessage: vi.fn(async () => ({ success: true })),
}));
vi.mock("../../../renderer/components/AIPanel/utils/copyService", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  copyMessage: copy.copyMessage,
}));

type Message = React.ComponentProps<typeof AssistantMessage>["message"];
const message = (extra: Partial<Message>): Message => ({
  id: "a1",
  role: "assistant",
  content: "这是回答",
  ...extra,
});

function renderMessage(extra: Partial<Message> = {}): HTMLElement {
  return render(<AssistantMessage message={message(extra)} isLast />).container;
}

describe("AssistantMessage", () => {
  afterEach(cleanup);

  it("中断时同时显示半截正文和错误提示", () => {
    renderMessage({ content: "错误：这里是正文", isError: true, streamError: "错误: 连接中断" });
    expect(screen.getByTestId("md").textContent).toBe("错误：这里是正文");
    expect(screen.getByRole("alert").textContent).toContain("连接中断");
  });

  it("没有角色标签，正文不套卡片", () => {
    const container = renderMessage();
    expect(container.textContent).not.toContain("Assistant");
    expect(container.querySelector(".message-role-label")).toBeNull();
    expect(screen.getByTestId("md").textContent).toBe("这是回答");
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("报错回复渲染成提示块：第一行是原因，第二行是供应商与模型，没有【】和“错误:”前缀", () => {
    const container = renderMessage({
      content: "错误: 【Anthropic 官方 · claude-sonnet-5-5】API Key 无效或没有权限",
    });
    const alert = screen.getByRole("alert");
    expect(alert.classList.contains("message-error")).toBe(true);
    expect([...alert.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      "API Key 无效或没有权限",
      "Anthropic 官方 · Claude Sonnet 5.5",
    ]);
    expect(alert.querySelector("svg")).toBeTruthy();
    expect(container.querySelector("[data-testid='md']")).toBeNull();
  });

  it("英文前缀 Error: 同样处理", () => {
    renderMessage({ content: "Error: request failed" });
    expect(screen.getByRole("alert").textContent).toBe("request failed");
  });

  it("引擎标记为报错的消息不需要前缀：供应商给的原文直接进提示块", () => {
    const container = renderMessage({
      content: "【OpenAI 官方 · gpt-6-luna】API Key 无效或没有权限",
      isError: true,
    });
    expect(screen.getByRole("alert").querySelector("p")?.textContent).toBe(
      "API Key 无效或没有权限",
    );
    expect(container.querySelector("[data-testid='md']")).toBeNull();
  });

  it("正常回复以 Error: 或 错误： 开头时照常渲染，不当成报错", () => {
    const content =
      "Error: Cannot find module 'foo' 这条报错的意思是依赖没有安装。\n\n```bash\nnpm i foo\n```";
    const container = renderMessage({ content, isError: false });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("md").textContent).toBe(content);
    expect(container.querySelector(".assistant-message")?.classList.contains("error")).toBe(false);
    cleanup();
    renderMessage({ content: "错误：这个词在这里只是正文的开头。", isError: false });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("正文中间提到 [已停止] 这几个字不算中断，也不会被删掉", () => {
    const content = "引擎在用户按下停止时会在末尾写入 [已停止] 这个标记，界面据此显示提示。";
    const container = renderMessage({ content, isError: false });
    expect(screen.getByTestId("md").textContent).toBe(content);
    expect(container.querySelector(".message-interrupted")).toBeNull();
  });

  it("报错或中断时，只有真的接了重试处理才显示“重试”", () => {
    // 操作栏在鼠标移到消息上时才出现
    const hover = (container: HTMLElement): void => {
      fireEvent.mouseEnter(container.querySelector(".assistant-message") as HTMLElement);
    };
    hover(renderMessage({ content: "错误: 请求失败" }));
    expect(screen.getAllByRole("button", { name: /复制/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "重新生成" })).toBeNull();
    cleanup();
    const onRetry = vi.fn();
    render(
      <AssistantMessage
        message={message({ content: "错误: 请求失败" })}
        isLast
        onRetry={onRetry}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(onRetry).toHaveBeenCalledWith("a1");
  });

  it("悬停时 Mod+Shift+C 复制为纯文本：按住 Shift 时键值是大写 C，也要认", async () => {
    const container = renderMessage({ content: "**加粗** 的回答", isError: false });
    fireEvent.mouseEnter(container.querySelector(".assistant-message") as HTMLElement);
    const mod = getPlatform() === "mac" ? { metaKey: true } : { ctrlKey: true };
    fireEvent.keyDown(document, { key: "C", shiftKey: true, ...mod });
    await vi.waitFor(() =>
      expect(copy.copyMessage).toHaveBeenCalledWith("**加粗** 的回答", "plaintext"),
    );
    copy.copyMessage.mockClear();
    fireEvent.keyDown(document, { key: "c", ...mod });
    await vi.waitFor(() =>
      expect(copy.copyMessage).toHaveBeenCalledWith("**加粗** 的回答", "markdown"),
    );
  });

  it("鼠标停在消息上时，在代码编辑器里按复制键不会被截走", async () => {
    const container = renderMessage({ content: "回答", isError: false });
    fireEvent.mouseEnter(container.querySelector(".assistant-message") as HTMLElement);
    const editor = document.createElement("div");
    editor.className = "monaco-editor";
    editor.innerHTML = "<textarea></textarea>";
    document.body.appendChild(editor);
    copy.copyMessage.mockClear();
    const mod = getPlatform() === "mac" ? { metaKey: true } : { ctrlKey: true };
    const allowed = fireEvent.keyDown(editor.querySelector("textarea")!, { key: "c", ...mod });
    expect(allowed).toBe(true);
    await Promise.resolve();
    expect(copy.copyMessage).not.toHaveBeenCalled();
    editor.remove();
  });

  it("停在某一步工具调用上时，那一步已经写了“已停止”，不再另起一行重复", () => {
    const stopped = { id: "t", name: "terminal_execute", args: { command: "ls" } };
    const container = renderMessage({
      content: "[已停止]",
      toolCalls: [{ ...stopped, status: "failed", error: "已停止" }],
    });
    expect(container.querySelector(".message-interrupted")).toBeNull();
    expect(screen.getAllByText("已停止")).toHaveLength(1);
  });

  it("停止隔离测试时单独说明清理进度，收到最终状态后不再提示等待", () => {
    const content = "开始测试\n\n[已停止后续请求]";
    const call = {
      id: "t",
      name: "isolated_test",
      args: {},
      status: "running",
      approvalLog: {
        decision: "approved",
        reason: "测试与本次要求一致",
        test: {
          path: "math.test.mjs",
          files: ["math.test.mjs"],
          bytes: 12,
          digest: "a",
          review: true,
        },
        stopping: true,
        time: 0,
        reviews: 1,
      },
    };
    const view = (status: "running" | "failed"): React.JSX.Element => (
      <AssistantMessage message={message({ content, toolCalls: [{ ...call, status }] })} isLast />
    );
    const { container, rerender } = render(view("running"));
    expect(container.textContent).toContain("已停止后续对话，等待测试副本清理完成。");
    expect(container.textContent).not.toContain("[已停止后续请求]");
    expect(screen.getByTestId("md").textContent).toBe("开始测试");
    rerender(view("failed"));
    expect(container.textContent).not.toContain("等待测试副本清理完成");
    expect(container.textContent).toContain("已停止后续对话。");
    expect(container.textContent).not.toContain("副本已清理");
  });

  it("被中断的回复：正文里去掉 [已停止] 标记，另起一行说明", () => {
    const container = renderMessage({ content: "写到一半\n\n[已停止]" });
    expect(screen.getByTestId("md").textContent?.trim()).toBe("写到一半");
    expect(container.querySelector(".message-interrupted")?.textContent).toBe("已手动停止生成");
  });

  it("计划卡片保留 .message-plan，用图标不用字形，完整展示 6 项", () => {
    const container = renderMessage({
      plan: {
        title: "实施计划",
        tasks: Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, label: `步骤 ${i + 1}` })),
      },
    });
    const plan = container.querySelector(".message-plan") as HTMLElement;
    expect(plan.textContent).toContain("实施计划");
    expect(plan.querySelectorAll(".plan-task")).toHaveLength(6);
    expect(plan.textContent).toContain("步骤 6");
    expect(iconGlyphs(plan.textContent ?? "")).toEqual([]);
  });

  it("工具名和状态不在已知列表里也能渲染", () => {
    const container = renderMessage({
      toolCalls: [{ id: "t1", name: "mystery_tool", args: { a: 1 }, status: "weird" }],
    });
    expect(container.querySelector(".message-process .tool-block")).toBeTruthy();
    expect(container.textContent).toContain("mystery tool");
  });

  it("顺序是：已存下的思考、工具记录、正在进行的思考、正文", () => {
    const { container } = render(
      <AssistantMessage
        message={message({
          thinkingContent: "上一轮想的",
          toolCalls: [{ id: "t1", name: "git_status", args: {}, status: "success" }],
        })}
        isLast
        isGenerating
        thinkingText="这一轮正在想"
        isThinking
      />,
    );
    const order = [
      ".thinking-block.done",
      ".tool-block",
      ".thinking-block.thinking",
      ".message-card",
    ];
    const nodes = order.map((selector) => container.querySelector(selector) as HTMLElement);
    expect(nodes.every(Boolean)).toBe(true);
    for (let i = 1; i < nodes.length; i++) {
      const relation = nodes[i - 1].compareDocumentPosition(nodes[i]);
      expect(relation & Node.DOCUMENT_POSITION_FOLLOWING, order[i]).toBeTruthy();
    }
  });

  it("只有工具调用、正文还是空的时候，不留一个空的正文块", () => {
    const container = renderMessage({
      content: "",
      toolCalls: [{ id: "t1", name: "git_status", args: {}, status: "success" }],
    });
    expect(container.querySelector(".message-card")).toBeNull();
  });

  it("旧消息带 thinkingContent 时显示可折叠的思考过程", () => {
    const container = renderMessage({ thinkingContent: "先想一想" } as Partial<Message>);
    expect(container.querySelector(".thinking-block")).toBeTruthy();
  });
});
