/**
 * 一次回复结束时的统一检查：哪些结束方式应当作错误报给用户，而不是显示成空回复
 * 或悄悄当作“已完成”。Claude 和 OpenAI 的结束标记不同，各自先翻译成这里的字段。
 */
import { LLM_ERROR_NAMES, namedError } from "../llm-client";

export interface ReplyEnd {
  /** 供应商明确表示拒答（Claude 的 refusal、OpenAI 的 refusal / content_filter） */
  refused: boolean;
  /** 拒答类别（Claude 的 stop_details.category），没有就不写 */
  refusalCategory?: string;
  /** 因输出长度上限结束 */
  hitLimit: boolean;
  /** 收到了结束标记（stop_reason / finish_reason）；没收到说明响应不是预期的格式或中途断了 */
  finished: boolean;
  hasText: boolean;
  toolCalls: number;
  /** 有工具调用没收完整：参数 JSON 解析不了，或内容块没结束 */
  toolCallCut?: boolean;
  /** 没解析出任何事件时响应体的开头，用来把中转站的报错原文带给用户 */
  rawHead?: string;
}

/** 类别的中文说明；类别来自 Anthropic 文档，出现新类别时只显示原文 */
const REFUSAL_CATEGORIES: Record<string, string> = {
  cyber: "网络安全",
  bio: "生物安全",
  frontier_llm: "AI 模型研发",
  reasoning_extraction: "要求输出内部推理",
  general_harms: "使用政策",
};

export function replyEndError(end: ReplyEnd): Error | null {
  if (end.refused) {
    const category = end.refusalCategory;
    const label = category ? REFUSAL_CATEGORIES[category] : undefined;
    const detail = category ? `（类别：${label ? `${label} ` : ""}${category}）` : "";
    return namedError(LLM_ERROR_NAMES.refusal, `模型拒绝回答这个请求${detail}`);
  }
  if (end.toolCallCut)
    return new Error(
      end.hitLimit
        ? "输出达到长度上限，工具调用被截断，没有执行。可以让模型分几步完成"
        : "模型返回的工具调用不完整，没有执行",
    );
  if (end.hasText || end.toolCalls > 0) return null;
  // 5.x 和 GPT-6 的思考 / 推理 token 都计入输出上限，可能只思考、不出正文
  if (end.hitLimit) return new Error("模型在思考阶段就用完了输出长度上限，没有产生回答");
  if (!end.finished) {
    const head = end.rawHead?.replace(/\s+/g, " ").trim().slice(0, 200);
    return new Error(
      head ? `接口返回的不是预期的格式：${head}` : "接口没有返回任何内容，请检查接口地址是否正确",
    );
  }
  return null;
}
