import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AIPanel } from "../../../renderer/components/AIPanel/AIPanel";
import { useAIStore } from "../../../renderer/stores";
import { iconGlyphs } from "../styles/css-helpers";

vi.mock("../../../renderer/components/AIPanel/UnifiedChatView", () => ({
  UnifiedChatView: () => <div data-testid="chat-stub" />,
}));
vi.mock("../../../renderer/components/AIPanel/ConversationList", () => ({
  ConversationList: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="history-stub" /> : null,
}));
vi.mock("../../../renderer/components/AIPanel/PendingChanges", () => ({
  PendingChanges: () => <div data-testid="pending-stub" />,
}));

const actions = {
  createConversation: vi.fn(() => "new"),
  renameConversation: vi.fn(),
  clearConversation: vi.fn(),
  deleteConversation: vi.fn(),
};

function renderPanel(): ReturnType<typeof vi.fn> {
  const onClose = vi.fn();
  render(<AIPanel onClose={onClose} width={368} />);
  return onClose;
}

const openMore = (): void => {
  fireEvent.click(screen.getByTestId("ai-more"));
};

describe("AIPanel 面板头", () => {
  beforeEach(() => {
    Object.values(actions).forEach((fn) => fn.mockClear());
    useAIStore.setState({
      conversations: [
        { id: "c1", title: "重构登录流程", messages: [], createdAt: "2026-12-22", model: "m" },
        { id: "c2", title: "另一个对话", messages: [], createdAt: "2026-12-21", model: "m" },
      ],
      activeConversationId: "c1",
      ...actions,
    });
  });
  afterEach(cleanup);

  it("标题是当前对话的名字，点击打开历史列表", () => {
    renderPanel();
    const title = screen.getByTestId("ai-title");
    expect(title.tagName).toBe("BUTTON");
    expect(title.textContent).toContain("重构登录流程");
    fireEvent.click(title);
    expect(screen.getByTestId("history-stub")).toBeTruthy();
  });

  it("右侧四个按钮：新建、历史、更多、关闭", () => {
    const onClose = renderPanel();
    const titles = ["新建对话", "历史对话", "更多操作", "关闭面板"];
    for (const title of titles) {
      const button = screen.getByTitle(title);
      expect(button.tagName, title).toBe("BUTTON");
      expect(button.classList.contains("ai-ctx-btn"), title).toBe(true);
    }
    fireEvent.click(screen.getByTitle("新建对话"));
    expect(actions.createConversation).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTitle("历史对话"));
    expect(screen.getByTestId("history-stub")).toBeTruthy();
    fireEvent.click(screen.getByTitle("关闭面板"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("重命名：回车提交，去掉首尾空白", () => {
    renderPanel();
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "重命名" }));
    const input = screen.getByLabelText("对话标题") as HTMLInputElement;
    expect(input.value).toBe("重构登录流程");
    fireEvent.change(input, { target: { value: "  新标题  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(actions.renameConversation).toHaveBeenCalledWith("c1", "新标题");
    expect(screen.queryByLabelText("对话标题")).toBeNull();
  });

  it("重命名：输入法选字时的回车和 Esc 归输入法", () => {
    renderPanel();
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "重命名" }));
    const input = screen.getByLabelText("对话标题") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "xinbiaoti" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(actions.renameConversation).not.toHaveBeenCalled();
    expect(input.value).toBe("xinbiaoti");
    expect(document.contains(input)).toBe(true);
  });

  it("打开和关闭历史时，被换掉的按钮上的焦点接到新的那一套标题栏上", () => {
    renderPanel();
    const history = screen.getByRole("button", { name: "历史对话" });
    history.focus();
    fireEvent.click(history);
    const back = screen.getByRole("button", { name: "返回对话" });
    expect(document.activeElement).toBe(back);
    fireEvent.click(back);
    expect(document.activeElement).toBe(screen.getByTestId("ai-title"));
  });

  it("面板刚出现时不抢焦点", () => {
    renderPanel();
    expect(document.activeElement).toBe(document.body);
  });

  it("焦点在别处时，历史关掉也不抢过来", () => {
    renderPanel();
    fireEvent.click(screen.getByTestId("ai-title"));
    const editor = document.createElement("textarea");
    document.body.appendChild(editor);
    editor.focus();
    fireEvent.click(screen.getByRole("button", { name: "返回对话" }));
    expect(document.activeElement).toBe(editor);
    editor.remove();
  });

  it("重命名：Esc 取消，空白或没改都不提交", () => {
    renderPanel();
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "重命名" }));
    fireEvent.change(screen.getByLabelText("对话标题"), { target: { value: "别的" } });
    fireEvent.keyDown(screen.getByLabelText("对话标题"), { key: "Escape" });
    expect(actions.renameConversation).not.toHaveBeenCalled();

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "重命名" }));
    fireEvent.change(screen.getByLabelText("对话标题"), { target: { value: "   " } });
    fireEvent.keyDown(screen.getByLabelText("对话标题"), { key: "Enter" });
    expect(actions.renameConversation).not.toHaveBeenCalled();
  });

  it("清空和删除要点两次：第一次只是变成确认", () => {
    renderPanel();
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "清空对话" }));
    expect(actions.clearConversation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "确认清空" }));
    expect(actions.clearConversation).toHaveBeenCalledWith("c1");

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "删除对话" }));
    expect(actions.deleteConversation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "确认删除" }));
    expect(actions.deleteConversation).toHaveBeenCalledWith("c1");
  });

  it("菜单按 Esc 关闭，再打开时确认状态已复位", () => {
    renderPanel();
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "删除对话" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    openMore();
    expect(screen.getByRole("menuitem", { name: "删除对话" })).toBeTruthy();
    expect(actions.deleteConversation).not.toHaveBeenCalled();
  });

  it("没有图标字形，也没有写死颜色的内联样式", () => {
    const { container } = render(<AIPanel onClose={vi.fn()} width={368} />);
    openMoreIn(container);
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
    expect(container.querySelectorAll('[style*="color"], [style*="background"]')).toHaveLength(0);
  });
});

function openMoreIn(container: HTMLElement): void {
  const more = container.querySelector<HTMLElement>('[data-testid="ai-more"]');
  if (more) fireEvent.click(more);
}
