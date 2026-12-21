/**
 * AI store 的模型相关状态：默认模型来自模型目录；不再有“智能路由”（自动换模型）的状态。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAIStore } from "../../../renderer/stores/useAIStore";
import { DEFAULT_CHAT_MODEL, DEFAULT_GPT_MODEL } from "../../../shared/models/catalog";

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

describe("默认模型跟着已配置的 Key 走（设计 5.1）", () => {
  const initial = useAIStore.getState();
  beforeEach(() => {
    useAIStore.setState({ mode: "chat", model: initial.model, modelByMode: initial.modelByMode });
  });

  it("只配了 OpenAI 的 Key：聊天类模式默认换成 GPT，Agent 仍是 Claude（GPT 暂不支持工具）", () => {
    useAIStore.getState().applyConfiguredFamilies({ claude: false, gpt: true });
    const state = useAIStore.getState();
    expect(state.model).toBe(DEFAULT_GPT_MODEL);
    expect(state.modelByMode).toEqual({
      chat: DEFAULT_GPT_MODEL,
      plan: DEFAULT_GPT_MODEL,
      agent: DEFAULT_CHAT_MODEL,
      debug: DEFAULT_GPT_MODEL,
    });
  });

  it.each([
    { claude: true, gpt: true },
    { claude: true, gpt: false },
    { claude: false, gpt: false },
  ])("其他情况不动默认模型：%o", (configured) => {
    useAIStore.getState().applyConfiguredFamilies(configured);
    expect(useAIStore.getState().model).toBe(DEFAULT_CHAT_MODEL);
    expect(useAIStore.getState().modelByMode.chat).toBe(DEFAULT_CHAT_MODEL);
  });

  it("用户已经自己选过模型的模式不覆盖", () => {
    useAIStore.getState().setModel("claude-opus-5-5");
    useAIStore.getState().applyConfiguredFamilies({ claude: false, gpt: true });
    const state = useAIStore.getState();
    expect(state.model).toBe("claude-opus-5-5");
    expect(state.modelByMode.chat).toBe("claude-opus-5-5");
    expect(state.modelByMode.plan).toBe(DEFAULT_GPT_MODEL);
  });
});

describe("启动时按主进程报告的 Key 配置调整默认模型", () => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).mindcode;
    vi.resetModules();
  });

  it("主进程说只配了 OpenAI：store 加载后聊天默认是 GPT", async () => {
    vi.resetModules();
    (window as unknown as Record<string, unknown>).mindcode = {
      ai: { getStats: async () => ({ configured: { claude: false, gpt: true } }) },
    };
    const { useAIStore: fresh } = await import("../../../renderer/stores/useAIStore");
    await new Promise((r) => setTimeout(r, 0));
    expect(fresh.getState().model).toBe(DEFAULT_GPT_MODEL);
    expect(fresh.getState().modelByMode.agent).toBe(DEFAULT_CHAT_MODEL);
  });

  it("取不到配置（旧主进程或出错）：保持默认，不抛错", async () => {
    vi.resetModules();
    (window as unknown as Record<string, unknown>).mindcode = {
      ai: { getStats: async () => Promise.reject(new Error("boom")) },
    };
    const { useAIStore: fresh } = await import("../../../renderer/stores/useAIStore");
    await new Promise((r) => setTimeout(r, 0));
    expect(fresh.getState().model).toBe(DEFAULT_CHAT_MODEL);
  });
});
