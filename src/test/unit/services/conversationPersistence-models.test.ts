/**
 * 旧对话里保存的模型可能是已删除的型号或供应商：读出来时换成默认模型。
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadConversations } from "../../../renderer/services/conversationPersistence";

const STORAGE_KEY = "mindcode-ai-conversations";

function stored(model: unknown): string {
  return JSON.stringify([
    {
      id: "c1",
      title: "旧对话",
      model,
      createdAt: "2026-01-01T00:00:00.000Z",
      messages: [{ id: "m1", role: "user", content: "hi", timestamp: "2026-01-01T00:00:00.000Z" }],
    },
  ]);
}

describe("对话读取时的模型迁移", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it.each(["deepseek-chat", "claude-opus-4-6", "[次]gemini-3-pro-preview", "codesuc-opus", null])(
    "保存的是 %s：读出来是默认模型",
    (old) => {
      localStorage.setItem(STORAGE_KEY, stored(old));
      const [conv] = loadConversations([]);
      expect(conv.model).toBe("claude-sonnet-5-5");
      expect(conv.messages[0].timestamp).toBeInstanceOf(Date);
    },
  );

  it("保存的是目录里的型号：保持不变", () => {
    localStorage.setItem(STORAGE_KEY, stored("gpt-6.2-sol"));
    expect(loadConversations([])[0].model).toBe("gpt-6.2-sol");
  });
});
