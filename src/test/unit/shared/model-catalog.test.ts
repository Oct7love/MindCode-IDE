/**
 * 模型目录是全应用唯一的模型清单：包含四个系列的当前对话型号。
 * 型号 ID 以官网为准（核对日期见 catalog.ts 文件头）。
 */
import { describe, expect, it } from "vitest";
import {
  MODEL_CATALOG,
  DEFAULT_CHAT_MODEL,
  DEFAULT_FAST_MODEL,
  DEFAULT_GPT_MODEL,
  familyOf,
  getModel,
  isInlineCompletionAvailable,
  modelsWith,
  resolveModelId,
} from "../../../shared/models/catalog";

describe("模型目录", () => {
  it("四个系列的对话模型，ID 与官网一致", () => {
    expect(MODEL_CATALOG.map((m) => m.id)).toEqual([
      "claude-fable-5-2",
      "claude-opus-5-6",
      "claude-sonnet-5-6",
      "claude-haiku-5-5",
      "gpt-6.3-astra",
      "gpt-6.2-sol",
      "gpt-6.1-terra",
      "gpt-6-luna",
      "deepseek-v4-pro",
      "deepseek-flash",
      "gemini-4-carbon",
      "gemini-4-neon",
      "gemini-helium",
      "gemini-4-hydrogen",
    ]);
    expect(new Set(MODEL_CATALOG.map((m) => m.family))).toEqual(
      new Set(["claude", "gpt", "deepseek", "gemini"]),
    );
  });

  it("默认模型都在目录里", () => {
    expect(getModel(DEFAULT_CHAT_MODEL)?.family).toBe("claude");
    expect(getModel(DEFAULT_FAST_MODEL)?.family).toBe("claude");
    expect(getModel(DEFAULT_GPT_MODEL)?.family).toBe("gpt");
  });

  it("旧的或未知的 ID 换成默认模型，目录里的 ID 原样返回", () => {
    for (const old of [
      "claude-opus-4-6",
      "claude-sonnet-4-5-20250929",
      "gpt-4o",
      "deepseek-chat",
      "[次]gemini-3-pro-preview",
      "",
      null,
      undefined,
    ])
      expect(resolveModelId(old)).toBe(DEFAULT_CHAT_MODEL);
    expect(resolveModelId("gpt-6.2-sol")).toBe("gpt-6.2-sol");
  });

  it("familyOf 只认目录里的模型", () => {
    expect(familyOf("claude-opus-5-6")).toBe("claude");
    expect(familyOf("gpt-6-luna")).toBe("gpt");
    expect(familyOf("claude-opus-4-6")).toBeUndefined();
  });

  it("内置模型均可调用工具，只有 DeepSeek Pro 不支持图片", () => {
    expect(modelsWith("tools")).toEqual(MODEL_CATALOG.map((m) => m.id));
    expect(modelsWith("vision")).toEqual(
      modelsWith("tools").filter((id) => id !== "deepseek-v4-pro"),
    );
  });

  it("行内补全在第一期关闭", () => {
    expect(isInlineCompletionAvailable()).toBe(false);
  });
});
