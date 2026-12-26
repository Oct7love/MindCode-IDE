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
    expect(splitThinking("<thinking>一</thinking>正文<thinking>二</thinking>结尾")).toMatchObject({
      text: "正文结尾",
      thinking: "一\n\n二",
    });
  });

  it("还没收完时，没写完的那段也算思考，不会混进正文；只收到半个标签时先不显示", () => {
    const thinking = { text: "开头", thinking: "想到一半", open: true };
    expect(splitThinking("开头<thinking>想到一半", false)).toEqual(thinking);
    expect(splitThinking("开头<thinking>想到一半</thin", false)).toEqual(thinking);
    expect(splitThinking("正文<thin", false)).toEqual({ text: "正文", thinking: "", open: false });
    expect(splitThinking("只有正文")).toEqual({ text: "只有正文", thinking: "", open: false });
  });

  it("收完了还没有结束标签：是模型忘了写，全部当正文，回答不能被藏起来", () => {
    expect(splitThinking("<thinking>\n- 先看排序\n\n改成按日期排。")).toEqual({
      text: "- 先看排序\n\n改成按日期排。",
      thinking: "",
      open: false,
    });
  });

  it.each([
    ["行内代码", "用 `<thinking>` 标签把分析包起来，最后写 `</thinking>`。后面的话。"],
    ["代码块", "示例：\n\n```xml\n<thinking>\n想\n</thinking>\n```\n\n完。"],
    ["没有代码标记的一句话", "把分析放进 <thinking> 里。"],
  ])("只是提到这个标签时原样留在正文里：%s", (_name, reply) => {
    expect(splitThinking(reply)).toEqual({ text: reply, thinking: "", open: false });
  });

  it("正在收的时候，代码里提到标签也不会把后面的话藏起来", () => {
    const reply = "用 `<thinking>` 标签";
    for (let end = 1; end <= reply.length; end++)
      expect(splitThinking(reply.slice(0, end), false).thinking).toBe("");
    expect(splitThinking("```xml\n<thinking>\n想", false).thinking).toBe("");
  });

  it("思考里有代码块时整段都是思考", () => {
    const reply = "<thinking>\n```ts\na();\n```\n</thinking>\n正文";
    expect(splitThinking(reply)).toEqual({
      text: "正文",
      thinking: "```ts\na();\n```",
      open: false,
    });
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
