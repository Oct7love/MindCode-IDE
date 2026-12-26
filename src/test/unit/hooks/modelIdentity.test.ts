/**
 * 询问模型身份时追加的“模型信息”块：不带 Emoji；
 * 以前保存的对话里带 Emoji 的旧写法仍然要被认出来（它们会在整理历史时被过滤掉）。
 */
import { describe, expect, it } from "vitest";
import {
  containsModelIdentity,
  getModelInfoSuffix,
} from "../../../renderer/components/AIPanel/hooks/useChatEngine";
import { iconGlyphs } from "../styles/css-helpers";

describe("模型信息块", () => {
  it("新追加的块没有图标字形，内容不变", () => {
    const suffix = getModelInfoSuffix("claude-sonnet-5-5", "Claude Sonnet 5.5");
    expect(iconGlyphs(suffix)).toEqual([]);
    expect(suffix).toContain("**模型信息**");
    expect(suffix).toContain("`claude-sonnet-5-5`");
    expect(suffix).toContain("Claude Sonnet 5.5");
  });

  it("新旧两种写法都会被识别为模型身份声明", () => {
    expect(containsModelIdentity(getModelInfoSuffix("claude-sonnet-5-5", "Claude"))).toBe(true);
    expect(containsModelIdentity("回答\n\n---\n\u{1F4CA} **模型信息**\n- 显示名称: X")).toBe(true);
    expect(containsModelIdentity("这段代码把两个数相加。")).toBe(false);
  });
});
