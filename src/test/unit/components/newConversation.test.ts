import { beforeEach, describe, expect, it, vi } from "vitest";
import { startFreshConversation } from "../../../renderer/components/AIPanel/newConversation";
import { useAIStore } from "../../../renderer/stores";

const createConversation = vi.fn(() => "new");
const greeting = {
  id: "1",
  role: "assistant" as const,
  content: "有什么我可以帮你的吗？",
  timestamp: new Date(),
};

function seed(messages: unknown[]): void {
  useAIStore.setState({
    conversations: [{ id: "c1", title: "新对话", messages, createdAt: "", model: "m" }] as never,
    activeConversationId: "c1",
    createConversation,
  });
}

describe("startFreshConversation", () => {
  beforeEach(() => createConversation.mockClear());

  it("当前对话已经聊过：新建一个", () => {
    seed([greeting, { id: "2", role: "user", content: "你好", timestamp: new Date() }]);
    startFreshConversation();
    expect(createConversation).toHaveBeenCalledTimes(1);
  });

  it("当前对话还是空的：直接用它，不再堆一个空对话", () => {
    seed([greeting]);
    startFreshConversation();
    expect(createConversation).not.toHaveBeenCalled();
  });

  it("没有任何对话：新建", () => {
    useAIStore.setState({ conversations: [], activeConversationId: "none", createConversation });
    startFreshConversation();
    expect(createConversation).toHaveBeenCalledTimes(1);
  });
});
