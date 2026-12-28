/**
 * AI store 的模型相关状态：默认模型来自模型目录；不再有“智能路由”（自动换模型）的状态。
 */
import { describe, expect, it } from "vitest";
import { useAIStore } from "../../../renderer/stores/useAIStore";
import { DEFAULT_CHAT_MODEL, DEFAULT_GPT_MODEL } from "../../../shared/models/catalog";

describe("useAIStore 模型状态", () => {
  it("默认模型是目录里的默认聊天模型，四种模式都一样", () => {
    const state = useAIStore.getState();
    expect(DEFAULT_CHAT_MODEL).toBe("claude-sonnet-5-6");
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

import { choices, rows } from "../providerFixture";
import { providerOptions } from "../../../shared/models/providers";
import { reconcile } from "../../../renderer/stores/useProviderStore";
describe("按模式选择供应商", () => {
  it("仅配置 GPT 时聊天使用 GPT，Agent 等待配置", () => {
    const selection = reconcile(
      choices.filter((m) => m.family === "gpt"),
      {},
    );
    expect(selection.chat).toBe("openai::v1::" + DEFAULT_GPT_MODEL);
    expect(selection.plan).toBe(selection.chat);
    expect(selection.debug).toBe(selection.chat);
    expect(selection.agent).toBe("");
  });
  it("有多个来源时等待选择，Agent 只预选唯一支持工具的来源", () => {
    const selection = reconcile(choices, {});
    expect(selection.chat).toBe("");
    expect(selection.agent).toBe("anthropic::v1::" + DEFAULT_CHAT_MODEL);
  });
  it("来源失效后保留不可用标记，不能按相同型号自动换供应商", () => {
    const other = providerOptions([{ ...rows[0], id: "other" }]);
    const before = reconcile(choices.slice(0, 4), {});
    const after = reconcile(other, before);
    expect(after.chat).toBe(before.chat);
    expect(other.find((m) => m.id === after.chat)).toBeUndefined();
  });
  it("选择独立，重启后保留", () => {
    const before = {
      chat: choices[1].id,
      plan: choices[3].id,
      agent: choices[0].id,
      debug: choices[4].id,
    };
    expect(reconcile(choices, JSON.parse(JSON.stringify(before)))).toEqual(before);
  });
  it("没有配置时，四种模式都不可发送", () => {
    expect(Object.values(reconcile([], {}))).toEqual(["", "", "", ""]);
  });
  it("OpenAI 格式的 Claude 不自动获得工具和图片能力", () => {
    expect(providerOptions([{ ...rows[0], kind: "relay", format: "openai" }])[0]).toMatchObject({
      toolCapable: false,
      vision: false,
    });
  });
});
