/**
 * 回复原文的拆分：正文与思考过程、报错的原因与来源、两条消息引用的内容是否相同。
 */
import { getModel } from "@shared/models/catalog";
import type { ContextItem } from "../../stores";

/** 依次认出：代码块、行内代码（里面写的 <thinking> 是在谈论这个标签），以及一段思考 */
const CODE_OR_THOUGHT =
  /^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:^[ \t]*\1[ \t]*$|(?![\s\S]))|`[^`\n]*(?:`|$)|<thinking>([\s\S]*?)(<\/thinking>|(?![\s\S]))/gm;
/** 末尾只收到半个标签 */
const PARTIAL_TAG = /<\/?[a-z]*$/;

/**
 * 一轮回复的原文拆成正文和思考过程。
 *
 * 没有结束标签的那一段怎么算，要看回复收完没有：还在收、中途停止、说到一半去调用工具（ended 为 false）
 * 是还没想完；已经收完就是模型忘了写，或者只是提到这个标签，必须当正文，否则回答会被收进折叠的思考里。
 */
export function splitThinking(
  raw: string,
  ended = true,
): { text: string; thinking: string; open: boolean } {
  const thoughts: string[] = [];
  let open = false;
  const text = (ended ? raw : raw.replace(PARTIAL_TAG, "")).replace(
    CODE_OR_THOUGHT,
    (all: string, _fence, thought: string | undefined, close: string, at: number) => {
      if (thought === undefined) return all;
      if (!close && ended) return /(?:^|\n)[ \t]*$/.test(raw.slice(0, at)) ? thought : all;
      open = !close;
      if (thought.trim()) thoughts.push(thought.trim());
      return "";
    },
  );
  return { text: text.trim(), thinking: thoughts.join("\n\n"), open };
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
