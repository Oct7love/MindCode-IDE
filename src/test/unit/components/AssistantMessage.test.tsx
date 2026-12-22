import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AssistantMessage } from "../../../renderer/components/AIPanel/AssistantMessage";
import { iconGlyphs } from "../styles/css-helpers";

vi.mock("../../../renderer/components/MarkdownRenderer", () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <div data-testid="md">{content}</div>,
  highlightCode: (code: string) => [code],
  getLanguageFromPath: () => "text",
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

  it("没有角色标签，正文不套卡片", () => {
    const container = renderMessage();
    expect(container.textContent).not.toContain("Assistant");
    expect(container.querySelector(".message-role-label")).toBeNull();
    expect(screen.getByTestId("md").textContent).toBe("这是回答");
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("报错回复渲染成提示块，原样保留供应商与模型信息，去掉“错误:”前缀", () => {
    const container = renderMessage({
      content: "错误: 【Anthropic 官方 · claude-sonnet-5-5】API Key 无效或没有权限",
    });
    const alert = screen.getByRole("alert");
    expect(alert.classList.contains("message-error")).toBe(true);
    expect(alert.textContent).toBe("【Anthropic 官方 · claude-sonnet-5-5】API Key 无效或没有权限");
    expect(alert.querySelector("svg")).toBeTruthy();
    expect(container.querySelector("[data-testid='md']")).toBeNull();
  });

  it("英文前缀 Error: 同样处理", () => {
    renderMessage({ content: "Error: request failed" });
    expect(screen.getByRole("alert").textContent).toBe("request failed");
  });

  it("被中断的回复：正文里去掉 [已停止] 标记，另起一行说明", () => {
    const container = renderMessage({ content: "写到一半\n\n[已停止]" });
    expect(screen.getByTestId("md").textContent?.trim()).toBe("写到一半");
    expect(container.querySelector(".message-interrupted")?.textContent).toBe("已停止");
  });

  it("计划卡片保留 .message-plan，用图标不用字形，超过 4 项时说明还有几项", () => {
    const container = renderMessage({
      plan: {
        title: "实施计划",
        tasks: Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, label: `步骤 ${i + 1}` })),
      },
    });
    const plan = container.querySelector(".message-plan") as HTMLElement;
    expect(plan.textContent).toContain("实施计划");
    expect(plan.querySelectorAll(".plan-task")).toHaveLength(4);
    expect(plan.textContent).toContain("还有 2 项");
    expect(iconGlyphs(plan.textContent ?? "")).toEqual([]);
  });

  it("工具名和状态不在已知列表里也能渲染", () => {
    const container = renderMessage({
      toolCalls: [{ id: "t1", name: "mystery_tool", args: { a: 1 }, status: "weird" }],
    });
    expect(container.querySelector(".message-tools")).toBeTruthy();
    expect(container.textContent).toContain("mystery tool");
  });

  it("旧消息带 thinkingContent 时显示可折叠的思考过程", () => {
    const container = renderMessage({ thinkingContent: "先想一想" } as Partial<Message>);
    expect(container.querySelector(".thinking-block")).toBeTruthy();
  });
});
