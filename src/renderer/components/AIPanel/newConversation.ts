import { useAIStore } from "../../stores";

/**
 * “新建 AI 对话”：当前对话已经聊过就新开一个；还是空的就直接用它，
 * 不让历史里堆出一串空的“新对话”。
 */
export function startFreshConversation(): void {
  const { getCurrentConversation, createConversation } = useAIStore.getState();
  const current = getCurrentConversation();
  if (!current || current.messages.some((message) => message.role === "user")) {
    createConversation();
  }
}

/** 请求把光标放进 AI 输入框（面板刚被打开时，输入框可能还没挂载，所以用事件而不是直接找元素） */
export const FOCUS_AI_INPUT_EVENT = "mindcode:focus-ai-input";

export function requestAIInputFocus(): void {
  window.dispatchEvent(new Event(FOCUS_AI_INPUT_EVENT));
}
