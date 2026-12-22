/**
 * 面板头与真实的历史列表一起测：历史列表自己监听“点外面就关”，
 * 标题和历史按钮是它的开关，再点一次必须能关上（不能被“先关、又打开”）。
 * 另外：回复生成期间不能清空或删除当前对话。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AIPanel } from "../../../renderer/components/AIPanel/AIPanel";
import { useAIStore } from "../../../renderer/stores";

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
  it("点标题打开历史列表，再点一次关上", async () => {
    render(<AIPanel onClose={vi.fn()} width={368} />);
    const title = screen.getByTestId("ai-title");
    press(title);
    expect(title.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("另一个对话")).toBeTruthy();
    await settle();
    press(title);
    expect(title.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("另一个对话")).toBeNull();
  });

  it("历史按钮同样是开关", async () => {
    render(<AIPanel onClose={vi.fn()} width={368} />);
    const history = screen.getByTitle("历史对话");
    press(history);
    expect(history.getAttribute("aria-pressed")).toBe("true");
    await settle();
    press(history);
    expect(history.getAttribute("aria-pressed")).toBe("false");
  });

  it("点面板里别的地方仍然会关掉历史列表", async () => {
    render(<AIPanel onClose={vi.fn()} width={368} />);
    press(screen.getByTestId("ai-title"));
    await settle();
    fireEvent.mouseDown(screen.getByTestId("chat-stub"));
    expect(screen.getByTestId("ai-title").getAttribute("aria-expanded")).toBe("false");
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
