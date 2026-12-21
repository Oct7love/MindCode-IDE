/**
 * 补全设置的读取规则：第一期行内补全关闭，enabled 恒为 false；
 * 保存的模型若已不在目录里，换成快模型。
 */
import { describe, expect, it, vi } from "vitest";

const { completionAvailable } = vi.hoisted(() => ({ completionAvailable: { value: false } }));
vi.mock("../../../shared/models/catalog", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isInlineCompletionAvailable: (): boolean => completionAvailable.value,
}));

import { resolveCompletionSettings } from "../../../main/ipc/completion-settings";

describe("resolveCompletionSettings", () => {
  it("补全关闭时 enabled 恒为 false，即使以前保存过 true", () => {
    completionAvailable.value = false;
    expect(resolveCompletionSettings({ "completion.enabled": true }).enabled).toBe(false);
  });

  it("补全开放时沿用保存的开关，没保存过默认关闭", () => {
    completionAvailable.value = true;
    expect(resolveCompletionSettings({ "completion.enabled": true }).enabled).toBe(true);
    expect(resolveCompletionSettings({}).enabled).toBe(false);
    completionAvailable.value = false;
  });

  it("保存的模型不在目录里时换成快模型，在目录里则保留", () => {
    expect(resolveCompletionSettings({ "completion.model": "deepseek-coder" }).model).toBe(
      "claude-haiku-5-5",
    );
    expect(resolveCompletionSettings({}).model).toBe("claude-haiku-5-5");
    expect(resolveCompletionSettings({ "completion.model": "claude-sonnet-5-5" }).model).toBe(
      "claude-sonnet-5-5",
    );
  });

  it("延迟沿用保存的值，默认 150", () => {
    expect(resolveCompletionSettings({}).debounceMs).toBe(150);
    expect(resolveCompletionSettings({ "completion.debounceMs": 300 }).debounceMs).toBe(300);
  });
});
