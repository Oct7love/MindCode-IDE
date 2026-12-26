/**
 * 面板头与真实的历史列表一起测：历史列表自己监听“点外面就关”，
 * 而面板头上的按钮在列表外面，按下时不能先把列表关掉、让这次点击落空。
 * 另外：回复生成期间不能清空或删除当前对话。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AIPanel } from "../../../renderer/components/AIPanel/AIPanel";
import { useAIStore, type Message } from "../../../renderer/stores";

vi.mock("../../../renderer/components/AIPanel/UnifiedChatView", () => ({
  UnifiedChatView: () => <div data-testid="chat-stub" />,
}));
vi.mock("../../../renderer/components/AIPanel/PendingChanges", () => ({
  PendingChanges: () => null,
}));

const actions = { clearConversation: vi.fn(), deleteConversation: vi.fn() };

beforeEach(() => {
  Object.values(actions).forEach((fn) => fn.mockClear());
  useAIStore.setState({
    conversations: [
      { id: "c1", title: "重构登录流程", messages: [], createdAt: "2026-12-22", model: "m" },
      { id: "c2", title: "另一个对话", messages: [], createdAt: "2026-12-21", model: "m" },
    ],
    activeConversationId: "c1",
    isLoading: false,
    ...actions,
  });
});
afterEach(cleanup);

/** 历史列表打开 10ms 后才开始监听外部点击 */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
  });

/** 真实的一次点击：先 mousedown，再 click */
const press = (el: HTMLElement): void => {
  fireEvent.mouseDown(el);
  fireEvent.click(el);
};

describe("AIPanel 面板头 + 历史列表", () => {
  const names = (): (string | null)[] =>
    [...document.querySelectorAll(".ai-ctx-bar button")].map(
      (b) => b.getAttribute("aria-label") ?? b.textContent,
    );

  it("打开历史后还是只有一层标题栏：返回、新建、关闭，没有第二套按钮", async () => {
    const { container } = render(<AIPanel onClose={vi.fn()} width={368} />);
    press(screen.getByTestId("ai-title"));
    expect(screen.getByRole("heading", { name: "历史对话" })).toBeTruthy();
    expect(names()).toEqual(["返回对话", "新建", "关闭面板"]);
    expect(screen.getByText("另一个对话")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /新建/ })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /关闭/ })).toHaveLength(1);
    expect(container.querySelector('svg[fill="currentColor"]')).toBeNull();
  });

  it("点返回回到对话，标题栏恢复原样", async () => {
    render(<AIPanel onClose={vi.fn()} width={368} />);
    press(screen.getByTitle("历史对话"));
    await settle();
    press(screen.getByRole("button", { name: "返回对话" }));
    expect(screen.queryByText("另一个对话")).toBeNull();
    expect(screen.getByTestId("ai-title").textContent).toContain("重构登录流程");
  });

  it("在历史里点新建：建一个对话并回到对话视图", async () => {
    render(<AIPanel onClose={vi.fn()} width={368} />);
    press(screen.getByTestId("ai-title"));
    await settle();
    press(screen.getByRole("button", { name: "新建" }));
    expect(useAIStore.getState().conversations).toHaveLength(3);
    expect(screen.queryByText("另一个对话")).toBeNull();
  });

  it("预览里看不到内部标记和报错的方括号前缀", () => {
    const at = new Date();
    const reply = (id: string, content: string, isError?: boolean): Message => ({
      id,
      role: "assistant",
      content,
      timestamp: at,
      isError,
    });
    useAIStore.setState({
      conversations: [
        {
          id: "c1",
          title: "报错的对话",
          messages: [reply("a", "【Anthropic 官方 · claude-sonnet-5-5】API Key 无效", true)],
          createdAt: "2026-12-22",
          model: "m",
        },
        {
          id: "c2",
          title: "停下的对话",
          messages: [reply("b", "写到一半\n\n[已停止]")],
          createdAt: "2026-12-21",
          model: "m",
        },
      ],
    });
    const { container } = render(<AIPanel onClose={vi.fn()} width={368} />);
    press(screen.getByTestId("ai-title"));
    const previews = [...container.querySelectorAll(".conv-item-preview")];
    expect(previews.map((p) => p.textContent)).toEqual(["API Key 无效", "写到一半"]);
  });

  it("点面板里别的地方仍然会关掉历史列表", async () => {
    render(<AIPanel onClose={vi.fn()} width={368} />);
    press(screen.getByTestId("ai-title"));
    await settle();
    fireEvent.mouseDown(screen.getByTestId("chat-stub"));
    expect(screen.queryByText("另一个对话")).toBeNull();
    expect(screen.getByTestId("ai-title")).toBeTruthy();
  });
});

describe("AIPanel 更多操作：回复生成中", () => {
  it("清空与删除停用并说明原因；重命名不受影响", () => {
    useAIStore.setState({ isLoading: true });
    render(<AIPanel onClose={vi.fn()} width={368} />);
    fireEvent.click(screen.getByTestId("ai-more"));
    const clear = screen.getByRole("menuitem", { name: "清空对话" }) as HTMLButtonElement;
    const remove = screen.getByRole("menuitem", { name: "删除对话" }) as HTMLButtonElement;
    expect(clear.disabled).toBe(true);
    expect(remove.disabled).toBe(true);
    expect(clear.title).toBe("回复还在生成，停止后才能清空");
    expect(remove.title).toBe("回复还在生成，停止后才能删除");
    fireEvent.click(clear);
    fireEvent.click(clear);
    expect(actions.clearConversation).not.toHaveBeenCalled();
    expect((screen.getByRole("menuitem", { name: "重命名" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("没有在生成时照常可用", () => {
    render(<AIPanel onClose={vi.fn()} width={368} />);
    fireEvent.click(screen.getByTestId("ai-more"));
    const clear = screen.getByRole("menuitem", { name: "清空对话" }) as HTMLButtonElement;
    expect(clear.disabled).toBe(false);
    fireEvent.click(clear);
    fireEvent.click(screen.getByRole("menuitem", { name: "确认清空" }));
    expect(actions.clearConversation).toHaveBeenCalledWith("c1");
  });
});
