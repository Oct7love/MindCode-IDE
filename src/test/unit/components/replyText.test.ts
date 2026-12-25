/** 从一轮回复的原文里拆出正文、思考过程；从报错原文里拆出原因与来源 */
import { describe, expect, it } from "vitest";
import {
  parseProviderError,
  replyPreview,
  sameRefs,
  splitThinking,
} from "../../../renderer/components/AIPanel/replyText";
import type { ContextItem } from "../../../renderer/stores";

describe("splitThinking", () => {
  it("思考与正文分开，多段思考以空行相连", () => {
    expect(splitThinking("<thinking>一</thinking>正文<thinking>二</thinking>结尾")).toEqual({
      text: "正文结尾",
      thinking: "一\n\n二",
    });
  });

  it("还没写完的思考（中途停止）也算思考，不会混进正文", () => {
    expect(splitThinking("开头<thinking>想到一半")).toEqual({
      text: "开头",
      thinking: "想到一半",
    });
    expect(splitThinking("只有正文")).toEqual({ text: "只有正文", thinking: "" });
  });
});

describe("parseProviderError", () => {
  it("把【供应商 · 模型】拆成来源，模型换成显示名", () => {
    expect(
      parseProviderError("【Anthropic 官方 · claude-sonnet-5-5】API Key 无效或没有权限"),
    ).toEqual({ reason: "API Key 无效或没有权限", source: "Anthropic 官方 · Claude Sonnet 5.5" });
  });

  it("不认识的模型显示原始 id；没有这个前缀时整段都是原因", () => {
    expect(parseProviderError("【某供应商 · my-model】超时").source).toBe("某供应商 · my-model");
    expect(parseProviderError("网络断开")).toEqual({ reason: "网络断开" });
    expect(parseProviderError("【提示】先登录")).toEqual({ reason: "【提示】先登录" });
  });
});

describe("replyPreview", () => {
  it("一行文字：去掉停止标记、报错前缀和换行", () => {
    expect(replyPreview("第一行\n\n第二行\n\n[已停止]")).toBe("第一行 第二行");
    expect(replyPreview("错误: 【OpenAI 官方 · gpt-6-luna】超时")).toBe("超时");
    expect(replyPreview("[已停止]")).toBe("");
  });
});

describe("sameRefs", () => {
  const ref = (label: string, path?: string): ContextItem => ({
    id: Math.random().toString(),
    type: "file",
    label,
    data: { path },
  });

  it("按类型和路径比较，与顺序和 id 无关；都没有引用也算相同", () => {
    expect(sameRefs([ref("a", "/a"), ref("b", "/b")], [ref("b", "/b"), ref("a", "/a")])).toBe(true);
    expect(sameRefs(undefined, [])).toBe(true);
    expect(sameRefs([ref("a", "/a")], [ref("a", "/other/a")])).toBe(false);
    expect(sameRefs([ref("a", "/a")], undefined)).toBe(false);
  });
});
