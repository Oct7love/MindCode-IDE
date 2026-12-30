import type { ApprovalLog, ApprovalMode } from "../../shared/agentPermissions";
import { create } from "zustand";
import {
  loadConversations,
  loadConversationsAsync,
  saveConversations,
} from "@services/conversationPersistence";
import { createNamedLogger } from "../utils/logger";
import { DEFAULT_CHAT_MODEL } from "@shared/models/catalog";
import type { FileChange } from "../components/AIPanel/MultiFileChanges";

const log = createNamedLogger("AIStore");

export type AIMode = "chat" | "plan" | "agent" | "debug";
export type ContextType =
  | "file"
  | "selection"
  | "folder"
  | "symbol"
  | "error"
  | "terminal"
  | "diff"
  // ContextPicker 实际产生的来源
  | "codebase"
  | "web"
  | "docs"
  | "git";

export interface ContextItem {
  id: string;
  type: ContextType;
  label: string;
  data: { path?: string; content?: string; range?: { start: number; end: number } };
  locked?: boolean;
}

export interface ToolCallStatus {
  approvalLog?: ApprovalLog;
  id: string;
  name: string;
  /** 工具实参来自模型输出的 JSON（ToolCallInfo.arguments），读取时逐字段收窄 */
  args: Record<string, unknown>;
  status: "pending" | "running" | "success" | "failed";
  result?: unknown;
  error?: string;
  /** 模型在调用它之前说的话（一轮里有几个调用时，记在第一个上） */
  note?: string;
  /** 写文件之前的备份，显示差异时拿它当原内容 */
  checkpointId?: string;
}

// Thinking UI 相关类型
export interface ThinkingUIData {
  ui: {
    title: string;
    mode: "thinking" | "answering" | "done";
    model: string;
    language: string;
    time_ms: number;
  };
  thought_summary: string[];
  trace: TraceEvent[];
  final_answer: string;
}

export interface TraceEvent {
  stage: "read" | "analyze" | "search" | "plan" | "edit" | "test" | "answer";
  label: string;
  status: "running" | "ok" | "warn" | "fail";
}

// 图片附件
export interface ImageAttachment {
  id: string;
  data: string; // base64 数据 (用于 API 请求)
  blobUrl?: string; // Blob URL (用于显示，更可靠)
  mimeType: "image/png" | "image/jpeg" | "image/gif" | "image/webp" | string;
  name?: string;
  size?: number; // 字节数
}

export interface Message {
  approvalMode?: ApprovalMode;
  /** 仅作历史展示，不带执行许可。 */
  rehearsal?: boolean;
  autoTrial?: boolean;
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  timestamp: Date;
  project?: string | null;
  planIssue?: string;
  target?: string;
  mode?: AIMode; // 发送时的模式
  contexts?: ContextItem[]; // 消息关联的上下文
  images?: ImageAttachment[]; // 图片附件
  toolCalls?: ToolCallStatus[]; // 工具调用及状态
  toolCallId?: string; // tool 消息的调用 ID
  plan?: Plan; // Plan 模式生成的计划
  thinkingUI?: ThinkingUIData; // Thinking UI 结构化数据
  thinkingContent?: string; // 思考过程内容（完成后保留用于折叠显示）
  fileChanges?: FileChange[]; // 多文件编辑变更
  /** 这条助手消息是不是一条报错。由引擎写入；以前保存的消息没有这个字段，界面对它们退回按“错误:”前缀判断 */
  isError?: boolean;
  /** 已收到的正文保留在 content，断流原因单独展示。 */
  streamError?: string;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: string;
  model: string;
}

export interface Plan {
  id: string;
  title: string;
  goal: string;
  assumptions: string[];
  milestones: { id: string; label: string; estimated: string; completed: boolean }[];
  tasks: {
    id: string;
    label: string;
    completed: boolean;
    files?: string[];
    dependsOn?: string[];
    acceptance?: string;
  }[];
  risks: string[];
  status: "draft" | "locked" | "executing" | "completed";
  version: number;
}

export interface AgentStep {
  id: string;
  label: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  output?: string;
}

export interface QueuedMessage {
  project?: string | null;
  target: string;
  images?: ImageAttachment[];
  id: string;
  content: string;
  contexts: ContextItem[];
  mode: AIMode;
  timestamp: Date;
}

// Phase 4: 待处理的代码变更
export interface PendingChange {
  id: string;
  path: string;
  oldContent: string;
  newContent: string;
  status: "pending" | "applied" | "rejected";
  messageId?: string; // 关联的消息 ID
  timestamp: Date;
}

interface AIState {
  mode: AIMode; // 当前模式
  model: string; // 当前模型（effectiveModel）
  modelByMode: Record<AIMode, string>; // 每模式独立存储模型选择
  conversations: Conversation[]; // 对话列表
  activeConversationId: string | null; // 当前对话 ID
  contexts: ContextItem[]; // 当前上下文
  isLoading: boolean; // 是否正在加载
  streamingText: string; // 流式输出文本
  thinkingText: string; // 思考过程文本
  isThinking: boolean; // 是否正在思考
  isPinned: boolean; // 面板是否固定
  currentPlan: Plan | null; // 当前 Plan
  agentSteps: AgentStep[]; // Agent 执行步骤
  debugInfo: { title: string; description: string; observations: string[] } | null; // 调试信息
  messageQueue: QueuedMessage[]; // 消息队列（AI 输出时用户发送的消息）
  isProcessingQueue: boolean; // 是否正在处理队列
  pendingChanges: PendingChange[]; // Phase 4: 待处理的代码变更
  // Thinking UI 相关
  thinkingUIData: Partial<ThinkingUIData> | null; // 当前流式 Thinking UI 数据
  thinkingUIStartTime: number | null; // Thinking UI 开始时间
  useThinkingUIMode: boolean; // 是否启用 Thinking UI 模式
}

interface AIActions {
  setMode: (mode: AIMode) => void;
  setModel: (model: string) => void;
  addContext: (item: ContextItem) => void;
  removeContext: (id: string) => void;
  clearContexts: () => void;
  setLoading: (loading: boolean) => void;
  setStreamingText: (text: string) => void;
  setThinkingText: (text: string) => void;
  setIsThinking: (thinking: boolean) => void;
  setPinned: (pinned: boolean) => void;
  createConversation: () => string;
  switchConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  renameConversation: (id: string, title: string) => void;
  clearConversation: (id: string) => void;
  // 下面三个都可以指定写进哪个对话；不传就是当前激活的对话
  addMessage: (
    message: Omit<Message, "id" | "timestamp">,
    conversationId?: string,
    reservedId?: string,
  ) => void;
  updateLastMessage: (content: string, extra?: Partial<Message>, conversationId?: string) => void;
  updateLastMessageToolCall: (
    toolCallId: string,
    update: Partial<ToolCallStatus>,
    conversationId?: string,
    replyId?: string,
  ) => void;
  deleteLastMessage: () => void;
  getCurrentConversation: () => Conversation | undefined;
  setPlan: (plan: Plan | null) => void;
  updatePlanTask: (taskId: string, completed: boolean) => void;
  setAgentSteps: (steps: AgentStep[]) => void;
  updateAgentStep: (stepId: string, status: AgentStep["status"]) => void;
  setDebugInfo: (info: AIState["debugInfo"]) => void;
  // 消息队列相关
  enqueueMessage: (
    content: string,
    contexts: ContextItem[],
    mode: AIMode,
    images?: ImageAttachment[],
    project?: string | null,
  ) => void;
  dequeueMessage: () => QueuedMessage | undefined;
  clearMessageQueue: () => void;
  setProcessingQueue: (processing: boolean) => void;
  getNextQueuedMessage: () => QueuedMessage | undefined;
  // Phase 4: 待处理变更相关
  addPendingChange: (change: Omit<PendingChange, "id" | "timestamp" | "status">) => string;
  updatePendingChangeStatus: (id: string, status: PendingChange["status"]) => void;
  removePendingChange: (id: string) => void;
  clearPendingChanges: () => void;
  getPendingChangeByPath: (path: string) => PendingChange | undefined;
  // Thinking UI 相关
  setThinkingUIData: (data: Partial<ThinkingUIData> | null) => void;
  setThinkingUIStartTime: (time: number | null) => void;
  setUseThinkingUIMode: (use: boolean) => void;
  updateLastMessageThinkingUI: (data: ThinkingUIData) => void;
  // T22: 多文件编辑
  updateMessageFileChanges: (messageId: string, changes: FileChange[]) => void;
}

const DEFAULT_MODEL = DEFAULT_CHAT_MODEL;

const defaultConversation: Conversation = {
  id: "1",
  title: "新对话",
  messages: [
    { id: "1", role: "assistant", content: "有什么我可以帮你的吗？", timestamp: new Date() },
  ],
  createdAt: new Date().toISOString(),
  model: DEFAULT_MODEL,
};

export const useAIStore = create<AIState & AIActions>((set, get) => {
  const initialConversations = loadConversations([defaultConversation]);

  return {
    mode: "chat",
    model: DEFAULT_MODEL,
    modelByMode: {
      chat: DEFAULT_MODEL,
      plan: DEFAULT_MODEL,
      agent: DEFAULT_MODEL,
      debug: DEFAULT_MODEL,
    },
    conversations: initialConversations,
    activeConversationId: initialConversations[0]?.id || "1",
    contexts: [],
    isLoading: false,
    streamingText: "",
    thinkingText: "",
    isThinking: false,
    isPinned: false,
    currentPlan: null,
    agentSteps: [],
    debugInfo: null,
    messageQueue: [],
    isProcessingQueue: false,
    pendingChanges: [],
    thinkingUIData: null,
    thinkingUIStartTime: null,
    useThinkingUIMode: false, // 默认关闭，可通过设置开启

    setMode: (mode) => set((state) => ({ mode, model: state.modelByMode[mode] })),
    setModel: (model) =>
      set((state) => ({ model, modelByMode: { ...state.modelByMode, [state.mode]: model } })),
    addContext: (item) => set((state) => ({ contexts: [...state.contexts, item] })),
    removeContext: (id) =>
      set((state) => ({ contexts: state.contexts.filter((c) => c.id !== id && !c.locked) })),
    clearContexts: () => set({ contexts: [] }),

    setLoading: (isLoading) => set({ isLoading }),
    setStreamingText: (streamingText) => set({ streamingText }),
    setThinkingText: (thinkingText) => set({ thinkingText }),
    setIsThinking: (isThinking) => set({ isThinking }),
    setPinned: (isPinned) => set({ isPinned }),

    createConversation: () => {
      const id = Date.now().toString();
      const newConv: Conversation = {
        id,
        title: "新对话",
        messages: [
          { id: "1", role: "assistant", content: "有什么我可以帮你的吗？", timestamp: new Date() },
        ],
        createdAt: new Date().toISOString(),
        model: get().model,
      };
      set((state) => {
        const newConversations = [newConv, ...state.conversations];
        saveConversations(newConversations);
        return {
          conversations: newConversations,
          activeConversationId: id,
          // 清理所有流式状态，防止渲染污染
          streamingText: "",
          thinkingText: "",
          isThinking: false,
          isLoading: false,
          thinkingUIData: null,
          thinkingUIStartTime: null,
        };
      });
      return id;
    },

    switchConversation: (id) =>
      set({
        activeConversationId: id,
        // 清理所有流式状态，防止渲染污染
        streamingText: "",
        thinkingText: "",
        isThinking: false,
        isLoading: false,
        thinkingUIData: null,
        thinkingUIStartTime: null,
      }),

    deleteConversation: (id) =>
      set((state) => {
        const filtered = state.conversations.filter((c) => c.id !== id);
        if (filtered.length === 0) {
          const newConv: Conversation = {
            ...defaultConversation,
            id: Date.now().toString(),
            createdAt: new Date().toISOString(),
          };
          saveConversations([newConv]);
          return { conversations: [newConv], activeConversationId: newConv.id };
        }
        const newActiveId =
          state.activeConversationId === id ? filtered[0].id : state.activeConversationId;
        saveConversations(filtered);
        return { conversations: filtered, activeConversationId: newActiveId };
      }),

    renameConversation: (id, title) =>
      set((state) => {
        const newConversations = state.conversations.map((c) =>
          c.id === id ? { ...c, title } : c,
        );
        saveConversations(newConversations);
        return { conversations: newConversations };
      }),

    clearConversation: (id) =>
      set((state) => {
        const newConversations = state.conversations.map((c) =>
          c.id === id
            ? {
                ...c,
                messages: [
                  {
                    id: "1",
                    role: "assistant" as const,
                    content: "有什么我可以帮你的吗？",
                    timestamp: new Date(),
                  },
                ],
                title: "新对话",
              }
            : c,
        );
        saveConversations(newConversations);
        return { conversations: newConversations };
      }),

    addMessage: (message, conversationId, reservedId) =>
      set((state) => {
        const msg: Message = {
          ...message,
          id: reservedId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          timestamp: new Date(),
          mode: message.mode || state.mode,
        };
        const activeId = conversationId ?? state.activeConversationId;
        const idx = state.conversations.findIndex((c) => c.id === activeId);
        if (idx === -1) return {};
        const conv = state.conversations[idx];
        const title =
          message.role === "user" && conv.messages.length <= 1
            ? message.content.slice(0, 20) + (message.content.length > 20 ? "..." : "")
            : conv.title;
        const updatedConv = { ...conv, messages: [...conv.messages, msg], title };
        const newConversations = [...state.conversations];
        newConversations[idx] = updatedConv;
        saveConversations(newConversations);
        return { conversations: newConversations };
      }),

    updateLastMessage: (content, extra, conversationId) =>
      set((state) => {
        const activeId = conversationId ?? state.activeConversationId;
        const idx = state.conversations.findIndex((c) => c.id === activeId);
        if (idx === -1) return {};
        const conv = state.conversations[idx];
        const msgs = [...conv.messages];
        if (msgs.length > 0)
          msgs[msgs.length - 1] = { ...msgs[msgs.length - 1], content, ...extra };
        const newConversations = [...state.conversations];
        newConversations[idx] = { ...conv, messages: msgs };
        // 计划展示后用户可能立即切换项目或重启，不能等 300ms 防抖窗口。
        saveConversations(newConversations, Boolean(extra?.plan || extra?.planIssue));
        return { conversations: newConversations };
      }),

    updateLastMessageToolCall: (toolCallId, update, conversationId, replyId) =>
      set((state) => {
        const activeId = conversationId ?? state.activeConversationId;
        const idx = state.conversations.findIndex((c) => c.id === activeId);
        if (idx === -1) return {};
        const conv = state.conversations[idx];
        const msgs = [...conv.messages];
        // 按调用 id 找消息：工具执行期间后面可能已经追加了排队的消息。
        // 从后往前找：供应商可能每次请求都从头编号，前面的回复里会有同样的 id
        const at = replyId
          ? msgs.findIndex((m) => m.id === replyId)
          : msgs
              .map((m) => m.toolCalls?.some((tc) => tc.id === toolCallId) ?? false)
              .lastIndexOf(true);
        const original = msgs[at]?.toolCalls?.find((tc) => tc.id === toolCallId);
        if (!original) return {};
        if (at !== -1) {
          msgs[at] = {
            ...msgs[at],
            toolCalls: msgs[at].toolCalls!.map((tc) =>
              tc.id === toolCallId ? { ...tc, ...update } : tc,
            ),
          };
        }
        const newConversations = [...state.conversations];
        newConversations[idx] = { ...conv, messages: msgs };
        // Save the intent to launch before IPC. After a crash this is unknown, never replayed.
        saveConversations(
          newConversations,
          (original.name === "terminal_execute" || original.name === "isolated_test") &&
            !!update.status,
        );
        return { conversations: newConversations };
      }),

    deleteLastMessage: () =>
      set((state) => {
        const activeId = state.activeConversationId;
        const idx = state.conversations.findIndex((c) => c.id === activeId);
        if (idx === -1) return {};
        const conv = state.conversations[idx];
        const newConversations = [...state.conversations];
        newConversations[idx] = { ...conv, messages: conv.messages.slice(0, -1) };
        saveConversations(newConversations);
        return { conversations: newConversations };
      }),

    getCurrentConversation: () => {
      const state = get();
      return state.conversations.find((c) => c.id === state.activeConversationId);
    },

    setPlan: (currentPlan) => set({ currentPlan }),
    updatePlanTask: (taskId, completed) =>
      set((state) => {
        if (!state.currentPlan) return {};
        return {
          currentPlan: {
            ...state.currentPlan,
            tasks: state.currentPlan.tasks.map((t) => (t.id === taskId ? { ...t, completed } : t)),
          },
        };
      }),

    setAgentSteps: (agentSteps) => set({ agentSteps }),
    updateAgentStep: (stepId, status) =>
      set((state) => ({
        agentSteps: state.agentSteps.map((s) => (s.id === stepId ? { ...s, status } : s)),
      })),

    setDebugInfo: (debugInfo) => set({ debugInfo }),

    // 消息队列相关
    enqueueMessage: (content, contexts, mode, images, project) =>
      set((state) => ({
        messageQueue: [
          ...state.messageQueue,
          {
            id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            content,
            target: state.model,
            project,
            contexts: [...contexts],
            images,
            mode,
            timestamp: new Date(),
          },
        ],
      })),

    dequeueMessage: () => {
      const state = get();
      if (state.messageQueue.length === 0) return undefined;
      const [first, ...rest] = state.messageQueue;
      set({ messageQueue: rest });
      return first;
    },

    clearMessageQueue: () => set({ messageQueue: [] }),

    setProcessingQueue: (isProcessingQueue) => set({ isProcessingQueue }),

    getNextQueuedMessage: () => {
      const state = get();
      return state.messageQueue[0];
    },

    // Phase 4: 待处理变更相关
    addPendingChange: (change) => {
      const id = `pc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      set((state) => ({
        pendingChanges: [
          ...state.pendingChanges,
          {
            ...change,
            id,
            status: "pending",
            timestamp: new Date(),
          },
        ],
      }));
      return id;
    },

    updatePendingChangeStatus: (id, status) =>
      set((state) => ({
        pendingChanges: state.pendingChanges.map((pc) => (pc.id === id ? { ...pc, status } : pc)),
      })),

    removePendingChange: (id) =>
      set((state) => ({
        pendingChanges: state.pendingChanges.filter((pc) => pc.id !== id),
      })),

    clearPendingChanges: () => set({ pendingChanges: [] }),

    getPendingChangeByPath: (path) => {
      const state = get();
      return state.pendingChanges.find((pc) => pc.path === path && pc.status === "pending");
    },

    // Thinking UI 相关
    setThinkingUIData: (thinkingUIData) => set({ thinkingUIData }),

    setThinkingUIStartTime: (thinkingUIStartTime) => set({ thinkingUIStartTime }),

    setUseThinkingUIMode: (useThinkingUIMode) => set({ useThinkingUIMode }),

    updateLastMessageThinkingUI: (data) =>
      set((state) => {
        const convId = state.activeConversationId;
        if (!convId) return state;
        const updatedConversations = state.conversations.map((c) => {
          if (c.id !== convId) return c;
          const msgs = [...c.messages];
          const lastIdx = msgs.length - 1;
          if (lastIdx >= 0 && msgs[lastIdx].role === "assistant") {
            msgs[lastIdx] = { ...msgs[lastIdx], thinkingUI: data, content: data.final_answer };
          }
          return { ...c, messages: msgs };
        });
        saveConversations(updatedConversations);
        return { conversations: updatedConversations };
      }),

    // T22: 按 messageId 更新消息的 fileChanges
    updateMessageFileChanges: (messageId, changes) =>
      set((state) => {
        const convId = state.activeConversationId;
        if (!convId) return state;
        const updatedConversations = state.conversations.map((c) => {
          if (c.id !== convId) return c;
          return {
            ...c,
            messages: c.messages.map((m) =>
              m.id === messageId ? { ...m, fileChanges: changes } : m,
            ),
          };
        });
        saveConversations(updatedConversations);
        return { conversations: updatedConversations };
      }),
  };
});

// 启动后异步从 IndexedDB 升级对话数据（如有更新版本）
loadConversationsAsync()
  .then((idbConversations) => {
    if (!idbConversations?.length) return;
    const current = useAIStore.getState().conversations;
    // IndexedDB 数据比 localStorage 更完整时才替换
    if (idbConversations.length >= current.length) {
      useAIStore.setState({ conversations: idbConversations });
      log.info("对话已从 IndexedDB 升级");
    }
  })
  .catch(() => {
    /* IndexedDB 不可用，静默降级 */
  });
