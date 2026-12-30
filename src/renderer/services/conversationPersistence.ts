/**
 * 对话持久化服务
 * 主存储: IndexedDB（无大小限制）
 * 降级存储: localStorage（同步加载，即时启动）
 */
import type { Conversation, Message, ToolCallStatus } from "@stores/useAIStore";
import { mindcodeDB } from "@services/indexedDB";
import { resolveModelId } from "@shared/models/catalog";

const STORAGE_KEY = "mindcode-ai-conversations";
const IDB_STORE = "settings";
const IDB_KEY = "conversations";

/** 每一步的工具结果最多存这么多字。界面只在点开那一步时才用到，模型的上下文里也没有它 */
const MAX_SAVED_RESULT = 4000;
const shortened = new WeakMap<object, unknown>();

/** 工具结果截短后再存：一次任务可能有几十步，读过的文件全文都留着会撑爆存储 */
function shortenResult(result: unknown): unknown {
  const cut = (text: string): string =>
    text.length > MAX_SAVED_RESULT ? `${text.slice(0, MAX_SAVED_RESULT)}\n…` : text;
  if (typeof result === "string") return cut(result);
  if (typeof result !== "object" || result === null) return result;
  if (shortened.has(result)) return shortened.get(result);
  let short: unknown = result;
  if (JSON.stringify(result).length > MAX_SAVED_RESULT) {
    const { content } = result as { content?: unknown };
    short =
      typeof content === "string" && content.length > MAX_SAVED_RESULT
        ? { ...result, content: cut(content) }
        : cut(JSON.stringify(result, null, 2));
  }
  shortened.set(result, short);
  return short;
}

function forStorage(message: Message): Message {
  if (!message.toolCalls) return message;
  return {
    ...message,
    toolCalls: message.toolCalls.map((tc) => ({ ...tc, result: shortenResult(tc.result) })),
  };
}

/** 上次没执行完的调用不会再继续，标成已停止；否则会一直转圈，或一直等确认 */
function settle(toolCalls: ToolCallStatus[] | undefined): ToolCallStatus[] | undefined {
  return toolCalls?.map((tc) =>
    tc.status === "pending" || tc.status === "running"
      ? {
          ...tc,
          approvalLog:
            tc.name === "isolated_test" && tc.approvalLog
              ? {
                  ...tc.approvalLog,
                  stopping: false,
                  decision: "cancelled" as const,
                  reason:
                    tc.status === "running" ? "应用中断，隔离结果与清理状态未知" : "已取消，未启动",
                }
              : tc.name === "terminal_execute" && tc.approvalLog
                ? {
                    ...tc.approvalLog,
                    stopping: false,
                    reason:
                      tc.status === "running" ? "应用中断，命令执行结果未知" : "已取消，未执行",
                  }
                : tc.approvalLog?.decision === "reviewing"
                  ? { ...tc.approvalLog, decision: "cancelled" as const, reason: "任务已停止" }
                  : tc.approvalLog,
          status: "failed" as const,
          error:
            tc.status === "running" && tc.name === "isolated_test"
              ? "隔离测试结果未知"
              : tc.status === "running" && tc.name === "terminal_execute"
                ? "应用中断，命令执行结果未知"
                : "已停止",
        }
      : tc,
  );
}

/** 反序列化对话（统一 timestamp → Date；已删除的旧模型换成默认模型；没执行完的工具调用收尾） */
function deserialize(parsed: Record<string, unknown>[]): Conversation[] {
  return parsed.map((c: Record<string, unknown>) => ({
    ...c,
    model:
      typeof c.model === "string" && c.model.includes("::")
        ? c.model
        : resolveModelId(typeof c.model === "string" ? c.model : null),
    messages: ((c.messages as Record<string, unknown>[]) || []).map((m) => ({
      ...m,
      timestamp: new Date(m.timestamp as string | number),
      ...(m.toolCalls ? { toolCalls: settle(m.toolCalls as ToolCallStatus[]) } : {}),
    })),
  })) as Conversation[];
}

/** 同步加载（localStorage，用于 Zustand store 初始化） */
export function loadConversations(fallback: Conversation[]): Conversation[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return deserialize(JSON.parse(stored));
  } catch (e) {
    console.error("[ConversationPersistence] localStorage 加载失败:", e);
  }
  return fallback;
}

/** 异步加载（IndexedDB 优先，用于启动后升级） */
export async function loadConversationsAsync(): Promise<Conversation[] | null> {
  try {
    const record = await mindcodeDB.get<{ key: string; value: Record<string, unknown>[] }>(
      IDB_STORE,
      IDB_KEY,
    );
    if (record?.value?.length) {
      console.log("[ConversationPersistence] 从 IndexedDB 加载", record.value.length, "个对话");
      return deserialize(record.value);
    }
  } catch (e) {
    console.warn("[ConversationPersistence] IndexedDB 加载失败:", e);
  }
  return null;
}

/** 保存对话（双写: localStorage 同步 + IndexedDB 异步） */
let _saveTimer: ReturnType<typeof setTimeout> | null = null;
export function saveConversations(conversations: Conversation[], immediate = false): void {
  if (_saveTimer) clearTimeout(_saveTimer);
  const doSave = () => {
    const toSave = conversations
      .slice(0, 50)
      .map((c) => ({ ...c, messages: c.messages.map(forStorage) }));
    // 同步写 localStorage（保证即时读取可用）
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch (e) {
      if (e instanceof DOMException && e.name === "QuotaExceededError") {
        console.warn("[ConversationPersistence] localStorage 配额超限，裁剪到 20 条");
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave.slice(0, 20)));
        } catch {
          /* localStorage 已满，仅依赖 IndexedDB */
        }
      }
    }
    // 异步写 IndexedDB（主存储，无大小限制）
    mindcodeDB.put(IDB_STORE, { key: IDB_KEY, value: toSave }).catch((e) => {
      console.warn("[ConversationPersistence] IndexedDB 写入失败:", e);
    });
  };
  if (immediate) {
    doSave();
    return;
  }
  _saveTimer = setTimeout(doSave, 300);
}
