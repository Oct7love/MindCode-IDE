/**
 * AI store 的模型相关状态：默认模型来自模型目录；不再有“智能路由”（自动换模型）的状态。
 */
import { describe, expect, it } from "vitest";
import { useAIStore } from "../../../renderer/stores/useAIStore";
import { DEFAULT_CHAT_MODEL } from "../../../shared/models/catalog";

describe("useAIStore 模型状态", () => {
  it("默认模型是目录里的默认聊天模型，四种模式都一样", () => {
    const state = useAIStore.getState();
    expect(DEFAULT_CHAT_MODEL).toBe("claude-sonnet-5-5");
    expect(state.model).toBe(DEFAULT_CHAT_MODEL);
    expect(Object.values(state.modelByMode)).toEqual([
      DEFAULT_CHAT_MODEL,
      DEFAULT_CHAT_MODEL,
      DEFAULT_CHAT_MODEL,
      DEFAULT_CHAT_MODEL,
    ]);
  });

  it("没有智能路由相关的状态和开关", () => {
    const state = useAIStore.getState() as unknown as Record<string, unknown>;
    for (const key of [
      "useSmartRouting",
      "setUseSmartRouting",
      "lastRoutingDecision",
      "setLastRoutingDecision",
    ])
      expect(state).not.toHaveProperty(key);
  });
});
