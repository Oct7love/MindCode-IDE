import type { AIMode, Message } from "../../stores";

export const modeLabel: Record<AIMode, string> = {
  chat: "Ask",
  agent: "Agent",
  plan: "Plan",
  debug: "Debug",
};
export interface Proposal {
  files?: string[];
  selectedSteps?: string[];
  text: string;
  label: string;
}
export interface Transfer extends Proposal {
  sourceId: string;
  conversationId: string;
  target: string;
  from: AIMode;
}

export function transferIssue(
  messages: Message[],
  sourceId: string,
  project: string | null,
  agent?: { id: string; toolCapable: boolean },
): string {
  if (!project) return "请先打开原项目";
  const source = messages.find((m) => m.id === sourceId);
  if (!source || source.project !== project) return "项目已变化或无法确认，请在当前项目重新提问";
  if (!agent?.toolCapable) return "请为 Agent 选择同一账号下支持工具的模型";
  const origin = agent.id.split("::").slice(0, 2).join("::") + "::";
  // 忽略界面生成的欢迎消息，核对其余所有会进入历史的来源。
  if (
    !source.target?.startsWith(origin) ||
    messages
      .slice(
        Math.max(
          0,
          messages.findIndex((m) => m.role === "user"),
        ),
      )
      .some((m) => !m.isError && (!m.target?.startsWith(origin) || m.project !== project))
  )
    return "来源或项目不一致，已暂停交接。请使用同一账号和项目的新对话。";
  if (source.plan && messages.filter((m) => m.plan).at(-1)?.id !== sourceId)
    return "计划已更新，请重新选择任务";
  return "";
}
