import { randomUUID } from "node:crypto";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import type { ChatCompletionAssistantMessageParam } from "openai/resources/chat/completions";
import type { ChatMessage, ToolCallInfo, ToolSchema } from "@shared/types/ai";

type Payload =
  | { protocol: "responses"; output: ResponseInputItem[] }
  | { protocol: "chat"; message: ChatCompletionAssistantMessageParam };
interface Round {
  target: string;
  payload: Payload;
  timer: ReturnType<typeof setTimeout>;
}

// 每一轮都会重新解析账号并新建客户端。签名和推理项只在本次工具循环内回传给原账号，
// 不进入渲染进程、会话历史或日志。取消、窗口关闭等没有后续请求的情况通过超时清理。
const rounds = new Map<string, Round>();
function drop(id: string): void {
  const record = rounds.get(id);
  if (record) clearTimeout(record.timer);
  rounds.delete(id);
}
export function rememberRound(target: string, calls: ToolCallInfo[], payload: Payload): void {
  if (!calls.length) return;
  if (rounds.size >= 256) drop(rounds.keys().next().value!);
  const id = randomUUID();
  const timer = setTimeout(() => drop(id), 30 * 60 * 1000);
  timer.unref?.();
  rounds.set(id, { target, payload, timer });
  calls[0].roundId = id;
}
export function previousRound(target: string, message: ChatMessage): Payload | undefined {
  const id = message.toolCalls?.[0]?.roundId;
  if (!id) return;
  const record = rounds.get(id);
  if (!record || record.target !== target) throw new Error("工具上下文已失效");
  record.timer.refresh?.();
  return record.payload;
}
export function finishRounds(target: string, messages: ChatMessage[]): void {
  for (const message of messages) {
    const id = message.toolCalls?.[0]?.roundId;
    if (id && rounds.get(id)?.target === target) drop(id);
  }
}

export function parseCalls(
  raw: { id: string; name: string; args: string }[],
  tools: ToolSchema[],
): ToolCallInfo[] {
  const ids = new Set<string>();
  return raw.map(({ id, name, args }) => {
    if (!id || ids.has(id) || !tools.some((tool) => tool.name === name))
      throw new Error("工具调用名称或 ID 无效");
    ids.add(id);
    const parsed: unknown = JSON.parse(args);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error("工具参数不是对象");
    return { id, name, arguments: parsed as Record<string, unknown> };
  });
}

export function imageUrls(message: ChatMessage): string[] {
  return (message.images ?? []).map(({ mimeType, data }) => {
    if (message.role !== "user" || !/^image\/(png|jpeg|webp|gif)$/i.test(mimeType) || !data)
      throw new Error("图片格式不受支持");
    return "data:" + mimeType + ";base64," + data.replace(/^data:image\/[\w.+-]+;base64,/i, "");
  });
}
