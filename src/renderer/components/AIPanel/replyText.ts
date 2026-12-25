/**
 * 回复原文的拆分：正文与思考过程、报错的原因与来源、两条消息引用的内容是否相同。
 */
import { getModel } from "@shared/models/catalog";
import type { ContextItem } from "../../stores";

/** 一轮回复的原文拆成正文和思考过程；还没写完的 <thinking>（中途停止）也算思考 */
export function splitThinking(raw: string): { text: string; thinking: string } {
  const thoughts: string[] = [];
  const text = raw.replace(/<thinking>([\s\S]*?)(?:<\/thinking>|$)/g, (_all, thought: string) => {
    if (thought.trim()) thoughts.push(thought.trim());
    return "";
  });
  return { text: text.trim(), thinking: thoughts.join("\n\n") };
}

/** 主进程给的报错是“【供应商 · 模型】原因”（见 llm-client 的 getUserFriendlyError） */
export function parseProviderError(text: string): { reason: string; source?: string } {
  const match = /^【([^】]+?) · ([^】]+)】\s*([\s\S]+)$/.exec(text);
  if (!match) return { reason: text };
  const [, provider, model, reason] = match;
  return { reason, source: `${provider} · ${getModel(model)?.label ?? model}` };
}

/** 历史列表里的一行预览：只留用户看得懂的文字 */
export function replyPreview(content: string): string {
  const text = content.replace(/^(?:错误|Error)[:：]\s*/, "").replace(/\[已停止\]\s*$/, "");
  return parseProviderError(text).reason.replace(/\s+/g, " ").trim();
}

const refKeys = (refs: ContextItem[] | undefined): string =>
  (refs ?? [])
    .map((ref) => `${ref.type}:${ref.data?.path ?? ref.label}`)
    .sort()
    .join("\n");

/** 两条消息引用的是不是同一组内容 */
export function sameRefs(a?: ContextItem[], b?: ContextItem[]): boolean {
  return refKeys(a) === refKeys(b);
}
