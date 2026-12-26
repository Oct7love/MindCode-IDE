import type { ContextItem } from "../../stores";

/**
 * 随用户消息一起保存的“引用了什么”：只留类型、名称和路径，供消息上方的小标签显示。
 * 文件内容不存进对话记录（它已经拼进发给模型的正文里，存两份只会让本地记录变大）。
 */
export function contextRefs(contexts: ContextItem[]): ContextItem[] | undefined {
  if (contexts.length === 0) return undefined;
  return contexts.map(({ id, type, label, data }) => ({
    id,
    type,
    label,
    data: { path: data?.path },
  }));
}
