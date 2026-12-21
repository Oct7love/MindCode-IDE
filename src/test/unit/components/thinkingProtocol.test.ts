/**
 * “可见推理协议”（让模型把分析写进 <thinking> 标签）只发给非 Claude 模型。
 * Claude 5.x 自带思考；Anthropic 的迁移指南要求删掉这类指令，
 * 否则请求可能被以 reasoning_extraction 类别拒答。
 */
import { describe, expect, it } from "vitest";
import { thinkingProtocolFor } from "../../../renderer/components/AIPanel/thinkingProtocol";
import { MODEL_CATALOG } from "../../../shared/models/catalog";

describe("thinkingProtocolFor", () => {
  it("所有 Claude 型号都不带这段指令", () => {
    for (const m of MODEL_CATALOG.filter((x) => x.family === "claude"))
      expect(thinkingProtocolFor(m.id)).toBe("");
  });

  it("GPT 型号保持原样", () => {
    expect(thinkingProtocolFor("gpt-6.2-sol")).toContain("<thinking>");
  });
});
