/**
 * useChatEngine - AI 对话核心引擎
 * 提取自 UnifiedChatView，负责 API 调用、工具执行、消息队列处理
 * 支持 Thinking UI 模式（Cursor 风格）
 * 发送、排队与重试都使用各自选定的目标
 */
import { useCallback, useRef, useEffect } from "react";
import { parsePlanReply } from "../planReply";
import { contextRefs } from "../contextRefs";
import { splitThinking } from "../replyText";
import { toolLabel } from "../aiIcons";
import { CONFIRMED_TOOLS, STOPPED } from "../toolSteps";
import { createNamedLogger } from "../../../utils/logger";
import type { Message } from "../../../stores";
import type { AIMode, ToolCallStatus, ThinkingUIData, ImageAttachment } from "../../../stores";
import { useAIStore } from "../../../stores";
import { useFileStore } from "../../../stores";
import { optionFor, useProviderStore } from "../../../stores/useProviderStore";
import { MODELS } from "../ModelPicker";
import {
  THINKING_UI_SYSTEM_PROMPT,
  buildThinkingUserPrompt,
  parseThinkingOutput,
} from "../../../../core/ai/thinking-prompt";
import type { ChatMessage, ToolCallInfo } from "@shared/types/ai";
import { agentToolService, type WriteApproval } from "../../../services/agentToolService";
import { collectCodebaseContext, formatCodebaseContext } from "../../../services/indexService";
import { messageCompressor } from "../../../../core/ai/messageCompressor";
import {
  DEVELOPERS,
  PROVIDER_LABELS,
  familyOf,
  getModel,
  modelsWith,
} from "@shared/models/catalog";
import { thinkingProtocolFor } from "../thinkingProtocol";

const log = createNamedLogger("ChatEngine");

/** 模型的上下文窗口大小（token 数），来自模型目录 */
function getContextWindow(model: string): number {
  return getModel(optionFor(model)?.model ?? model)?.contextWindow ?? 200000;
}

import {
  protectedFile,
  MODE_TOOLS,
  type TaskPermission,
} from "../../../../shared/agentPermissions";

// 支持图片/视觉的模型列表（来自模型目录）
const VISION_CAPABLE_MODELS = modelsWith("vision");

function userRequest(model: string, content: string, images?: ImageAttachment[]): ChatMessage {
  if (!images?.length) return { role: "user", content };
  if (!(optionFor(model)?.vision ?? VISION_CAPABLE_MODELS.includes(model))) {
    return { role: "user", content: "[当前模型不支持图片识别，图片已忽略]\n\n" + content };
  }
  return {
    role: "user",
    content: content || "请描述这张图片",
    images: images.map(({ mimeType, data }) => ({
      mimeType,
      data: data.replace(/^data:image\/[\w.+-]+;base64,/i, ""),
    })),
  };
}

// 检测是否是询问模型身份的问题
const isModelIdentityQuestion = (text: string): boolean => {
  const patterns = [
    /你是什么模型/i,
    /你是哪个模型/i,
    /你是谁/i,
    /你叫什么/i,
    /what model/i,
    /which model/i,
    /who are you/i,
    /你的名字/i,
    /你是.*(?:AI|助手|模型)/i,
    /使用的.*模型/i,
    /(?:当前|现在).*模型/i,
    /模型.*是什么/i,
    /什么.*模型/i,
  ];
  return patterns.some((p) => p.test(text));
};

// 检测消息是否包含模型身份声明（用于过滤历史）
export const containsModelIdentity = (text: string): boolean => {
  const patterns = [
    /^(?:你好[！!]?\s*)?我是\s*\**\s*(?:Claude|GPT|Gemini|DeepSeek|GLM|Qwen|通义|文心|星火|MindCode)/im,
    /^(?:Hi[,.]?\s*)?I(?:'m| am)\s*(?:Claude|GPT|Gemini|DeepSeek|GLM)/im,
    /我是.*(?:由|开发的).*(?:AI|助手|模型)/i,
    /I am an? AI (?:assistant|model)/i,
    // 我们追加的模型信息块；以前保存的对话里它前面带一个 Emoji（U+1F4CA）
    /(?:\u{1F4CA}\s*)?\*\*模型信息\*\*/u,
  ];
  return patterns.some((p) => p.test(text));
};

/**
 * 发给模型的历史，从用户的第一句话开始（新对话开头的问候是界面自己写的）。两类消息不发：
 * - 正文为空的（只调用了工具就被停止、或没有内容的回复）：供应商会拒收空消息，整个对话就再也发不出去；
 * - 涉及模型身份的：换过模型以后，旧回答里的“我是某某”会让新模型认错自己。
 */
const toChatHistory = (
  messages: Message[],
  askingIdentity: boolean,
): { role: "user" | "assistant"; content: string }[] => {
  const history = messages
    .filter((m) => m.role !== "system" && !m.isError && m.content.trim() !== "")
    .filter((m) =>
      m.role === "assistant"
        ? !containsModelIdentity(m.content)
        : !(askingIdentity && isModelIdentityQuestion(m.content)),
    )
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  const start = history.findIndex((m) => m.role === "user");
  return start < 0 ? [] : history.slice(start);
};

// 生成模型身份信息后缀
export const getModelInfoSuffix = (modelId: string, modelName: string): string => {
  const selected = optionFor(modelId);
  modelId = selected?.model ?? modelId;
  const family = familyOf(modelId);
  const provider = selected?.provider ?? (family ? PROVIDER_LABELS[family] : "未知");
  return `\n\n---\n**模型信息**\n- 显示名称: ${modelName}\n- 实际模型: \`${modelId}\`\n- 服务商: ${provider}`;
};

interface ToolResult {
  success: boolean;
  data?: unknown;
  error?: string;
  checkpointId?: string;
}

interface PendingConfirm {
  call: ToolCallStatus;
  resolve: (ok: boolean | WriteApproval) => void;
}

interface ChatEngineOptions {
  onTestInvalid?: (reason: string, path: string) => void;
  onPendingConfirm: (confirm: PendingConfirm | null) => void;
}

/** 一次发送。回复只属于发起它的对话：写入都带对话 id，被切走或被新的发送取代后就作废 */
import { ApprovalSession } from "../../../services/approvalSession";
interface Run {
  approvals?: ApprovalSession;
  rehearsal?: boolean;
  invalid?: string;
  target?: string;
  conversationId: string;
  /** 用户按了停止 */
  stopped: boolean;
  /** 已经正常收尾 */
  done: boolean;
  /** 当前这一轮已收到的原文，中断时用来保留半截回复 */
  text: string;
  /** 取消正在进行的请求 */
  cancel: (() => void) | null;
  /** 关掉正在等待的工具确认（按取消处理） */
  dismissConfirm: (() => void) | null;
  /** 会读写项目里的文件：路径都是相对开始时的那个项目 */
  usesTools: boolean;
}

/** 工具循环的次数上限 */
const MAX_TOOL_ROUNDS = 50;

/** 这次发送正在写的那条回复 */
function currentReply(run: Run): Message | undefined {
  const reply = useAIStore
    .getState()
    .conversations.find((c) => c.id === run.conversationId)
    ?.messages.at(-1);
  return reply?.role === "assistant" ? reply : undefined;
}

/** 把新的思考接在已经存下的后面；都没有就不写这个字段 */
function withThinking(run: Run, thinking: string): Pick<Message, "thinkingContent"> {
  const all = [currentReply(run)?.thinkingContent, thinking].filter(Boolean).join("\n\n");
  return all ? { thinkingContent: all } : {};
}

export function useChatEngine(options: ChatEngineOptions) {
  const { onTestInvalid } = options;
  const {
    mode: currentMode,
    model: currentModel,
    getCurrentConversation,
    addMessage,
    isLoading,
    setLoading,
    streamingText,
    setStreamingText,
    contexts,
    thinkingText,
    setThinkingText,
    isThinking,
    setIsThinking,
    updateLastMessage,
    updateLastMessageToolCall,
    enqueueMessage,
    dequeueMessage,
    clearMessageQueue,
    messageQueue,
    // Thinking UI 相关
    useThinkingUIMode,
    thinkingUIData,
    thinkingUIStartTime,
    setThinkingUIData,
    setThinkingUIStartTime,
    updateLastMessageThinkingUI,
    // 对话切换相关
    activeConversationId,
  } = useAIStore();
  const { workspaceRoot, getActiveFile } = useFileStore();

  const runRef = useRef<Run | null>(null);
  const lastConversationIdRef = useRef<string | null>(null);
  /** 收到了、还没显示出来的原文；null 表示没有 */
  const unshown = useRef<string | null>(null);

  const startRun = useCallback((conversationId: string): Run => {
    runRef.current?.approvals?.cancel();
    runRef.current?.cancel?.();
    const run: Run = {
      conversationId,
      stopped: false,
      done: false,
      text: "",
      cancel: null,
      dismissConfirm: null,
      usesTools: false,
    };
    runRef.current = run;
    return run;
  }, []);

  /** 没有被切走，也没有被新的发送取代 */
  const isCurrent = useCallback((run: Run): boolean => runRef.current === run, []);

  /** 所属对话正显示在面板里：只有这时才能动共用的流式状态 */
  const isVisible = useCallback(
    (run: Run): boolean =>
      runRef.current === run && useAIStore.getState().activeConversationId === run.conversationId,
    [],
  );

  /** 还没发出的排队消息留在原对话里，不能发到别的对话 */
  const parkQueue = useCallback(
    (run: Run): void => {
      for (let next = dequeueMessage(); next; next = dequeueMessage()) {
        addMessage(
          {
            role: "user",
            content: next.content || "(图片)",
            images: next.images,
            mode: next.mode,
            target: next.target,
            project: next.project,
            contexts: contextRefs(next.contexts),
          },
          run.conversationId,
        );
      }
    },
    [addMessage, dequeueMessage],
  );

  /** 中断时收尾：已收到的正文和思考都留下，还没执行的调用标成已停止 */
  const closeInterrupted = useCallback(
    (run: Run): void => {
      const reply = currentReply(run);
      if (!reply) return;
      const { text, thinking } = splitThinking(run.text, false);
      const kept = text || reply.content;
      const stopped = reply.toolCalls?.some(
        (t) =>
          (t.name === "terminal_execute" || t.name === "isolated_test") && t.status === "running",
      )
        ? "[已停止后续请求]"
        : "[已停止]";
      updateLastMessage(
        run.invalid ? kept : kept ? kept + "\n\n" + stopped : stopped,
        {
          ...withThinking(run, thinking),
          ...(reply.toolCalls && {
            toolCalls: reply.toolCalls.map((tc) =>
              run.invalid &&
              tc.name === "isolated_test" &&
              tc.approvalLog &&
              !tc.approvalLog.testResult &&
              (tc.status !== "running" || !tc.approvalLog.testStage)
                ? {
                    ...tc,
                    status: "failed" as const,
                    error: run.invalid,
                    approvalLog: {
                      ...tc.approvalLog,
                      decision: "cancelled" as const,
                      expired: true,
                      reason: run.invalid,
                    },
                  }
                : tc.status === "running" &&
                    (tc.name === "terminal_execute" || tc.name === "isolated_test") &&
                    tc.approvalLog &&
                    !tc.approvalLog.execution
                  ? { ...tc, approvalLog: { ...tc.approvalLog, stopping: true } }
                  : tc.status === "pending"
                    ? {
                        ...tc,
                        approvalLog:
                          tc.approvalLog?.decision === "reviewing" || tc.approvalLog?.test
                            ? {
                                ...tc.approvalLog,
                                decision: "cancelled" as const,
                                reason: "任务已停止",
                              }
                            : tc.approvalLog,
                        status: "failed" as const,
                        error: STOPPED,
                      }
                    : tc,
            ),
          }),
        },
        run.conversationId,
      );
    },
    [updateLastMessage],
  );

  /** 放弃一次发送：停掉请求和确认框，把半截回复留在它自己的对话里 */
  const abandonRun = useCallback(
    (run: Run): void => {
      run.approvals?.cancel();
      runRef.current = null;
      unshown.current = null;
      if (!run.done && !run.stopped) {
        closeInterrupted(run);
        setLoading(false);
      }
      parkQueue(run);
      run.cancel?.();
      run.dismissConfirm?.();
    },
    [closeInterrupted, parkQueue, setLoading],
  );

  // 对话切换（含新建、删除）：放弃上一个对话里还没结束的回复
  useEffect(() => {
    const run = runRef.current;
    if (
      run &&
      lastConversationIdRef.current !== null &&
      lastConversationIdRef.current !== activeConversationId
    ) {
      log.info("对话切换，停止当前流式请求");
      abandonRun(run);
    }
    lastConversationIdRef.current = activeConversationId;
  }, [activeConversationId, abandonRun]);

  /** 把已经收到的原文拆成正文和思考显示出来。来得再快，一帧也只显示一次 */
  const showReply = useCallback(
    (raw: string): void => {
      const scheduled = unshown.current !== null;
      unshown.current = raw;
      if (scheduled) return;
      setTimeout(() => {
        if (unshown.current === null) return; // 这期间已经收尾了
        const { text, thinking, open } = splitThinking(unshown.current, false);
        unshown.current = null;
        setStreamingText(text);
        setThinkingText(thinking);
        setIsThinking(open);
      }, 16);
    },
    [setStreamingText, setThinkingText, setIsThinking],
  );

  // 重置思考状态
  const resetThinkingState = useCallback(() => {
    unshown.current = null;
    setThinkingText("");
    setIsThinking(false);
  }, [setThinkingText, setIsThinking]);

  // === Thinking UI 模式相关 ===

  // Thinking UI 模式收到的原文
  const thinkingUIBufferRef = useRef("");

  // 处理 Thinking UI 流式输出（buffer 是到目前为止收到的全部）
  const handleThinkingUIToken = useCallback(
    (buffer: string) => {
      thinkingUIBufferRef.current = buffer;

      // 尝试增量解析 JSON
      try {
        const partialData: Partial<ThinkingUIData> = {
          ui: { title: "Thinking…", mode: "thinking", model: "", language: "", time_ms: 0 },
          thought_summary: [],
          trace: [],
          final_answer: "",
        };

        // 检测 ui.mode
        const modeMatch = buffer.match(/"mode"\s*:\s*"(\w+)"/);
        if (modeMatch && partialData.ui) {
          partialData.ui.mode = modeMatch[1] as ThinkingUIData["ui"]["mode"];
          if (modeMatch[1] === "done") {
            partialData.ui.title = "Done";
          } else if (modeMatch[1] === "answering") {
            partialData.ui.title = "Answering…";
          }
        }

        // 检测 ui.model
        const modelMatch = buffer.match(/"model"\s*:\s*"([^"]+)"/);
        if (modelMatch && partialData.ui) {
          partialData.ui.model = modelMatch[1];
        }

        // 检测 thought_summary 数组
        const thoughtMatch = buffer.match(/"thought_summary"\s*:\s*\[([\s\S]*?)\]/);
        if (thoughtMatch) {
          try {
            partialData.thought_summary = JSON.parse(`[${thoughtMatch[1]}]`);
          } catch {}
        }

        // 检测 trace 数组
        const traceMatch = buffer.match(/"trace"\s*:\s*\[([\s\S]*?)\]/);
        if (traceMatch) {
          try {
            partialData.trace = JSON.parse(`[${traceMatch[1]}]`);
          } catch {}
        }

        // 检测 final_answer（可能不完整）
        const answerMatch = buffer.match(/"final_answer"\s*:\s*"((?:[^"\\]|\\.)*)(?:"|$)/);
        if (answerMatch) {
          partialData.final_answer = answerMatch[1]
            .replace(/\\n/g, "\n")
            .replace(/\\t/g, "\t")
            .replace(/\\"/g, '"')
            .replace(/\\\\/g, "\\");
        }

        setThinkingUIData(partialData);
      } catch {
        /* 忽略解析错误 */
      }
    },
    [setThinkingUIData],
  );

  // 完成 Thinking UI 解析
  const finishThinkingUI = useCallback((): ThinkingUIData | null => {
    const buffer = thinkingUIBufferRef.current;
    const parsed = parseThinkingOutput(buffer);

    if (parsed) {
      // 设置耗时
      if (thinkingUIStartTime) {
        parsed.ui.time_ms = Date.now() - thinkingUIStartTime;
      }
      parsed.ui.mode = "done";
      setThinkingUIData(parsed);
      updateLastMessageThinkingUI(parsed);
      return parsed;
    }

    return null;
  }, [thinkingUIStartTime, setThinkingUIData, updateLastMessageThinkingUI]);

  // 重置 Thinking UI 状态
  const resetThinkingUI = useCallback(() => {
    thinkingUIBufferRef.current = "";
    setThinkingUIData(null);
    setThinkingUIStartTime(null);
  }, [setThinkingUIData, setThinkingUIStartTime]);

  // 路径解析
  const _resolvePath = useCallback(
    (p: string) => {
      if (p?.match(/^[a-zA-Z]:[/\\]/) || p?.startsWith("/")) return p;
      return workspaceRoot ? `${workspaceRoot}/${p}`.replace(/\\/g, "/") : p;
    },
    [workspaceRoot],
  );

  // 工具执行 - 使用 AgentToolService（安全检查 + 检查点 + 结果截断 + 审计日志）
  useEffect(() => {
    agentToolService.setContext({
      workspaceRoot,
      getActiveFile: () => {
        const f = getActiveFile();
        return f && !protectedFile(f.path) ? { path: f.path, content: f.content } : null;
      },
    });
  }, [workspaceRoot, getActiveFile]);

  const executeTool = useCallback(
    (name: string, args: Record<string, unknown>) => agentToolService.execute(name, args),
    [],
  );

  // 工具确认 Promise
  const confirmTool = useCallback(
    (run: Run, call: ToolCallStatus): Promise<boolean | WriteApproval> => {
      return new Promise((resolve) => {
        run.dismissConfirm = () => {
          options.onPendingConfirm(null);
          resolve(false);
        };
        options.onPendingConfirm({
          call,
          resolve: (ok) => {
            run.dismissConfirm = null;
            resolve(ok);
          },
        });
      });
    },
    [options],
  );

  // 生成系统提示词 - 带可见推理协议
  const getSystemPrompt = useCallback(
    (mode: AIMode, model: string) => {
      const active = getActiveFile();
      const activeFile = active && !protectedFile(active.path) ? active : undefined;
      const modelInfo = optionFor(model) ?? MODELS.find((m) => m.id === model) ?? MODELS[0];

      // 上下文信息
      const context = !modelInfo.toolCapable
        ? "[无工具权限，仅依据用户提供的资料，不声称读过项目]"
        : workspaceRoot
          ? `[工作区: ${workspaceRoot}${activeFile ? `, 当前文件: ${activeFile.path}` : ""}]`
          : "[未打开工作区]";

      // 身份信息
      const identityNote = `(你是 ${modelInfo.name}，由 ${DEVELOPERS[modelInfo.family]} 开发。仅在被问到时才说明身份。)`;

      // 可见推理协议（Claude 型号不带，见 thinkingProtocol.ts）
      const thinkingProtocol = modelInfo.family === "claude" ? "" : thinkingProtocolFor(model);

      // 工具使用指南
      const toolGuide =
        workspaceRoot && modelInfo.toolCapable
          ? `
**工具使用策略：**
- 阅读项目时：先 listDir 了解结构，再递归读取关键目录（src/, core/, main/）
- 理解代码时：读取入口文件、配置文件、README、主要模块
- 搜索代码时：用 workspace_search 快速定位关键词
- 大文件：使用 startLine/endLine 参数分段读取
- 每次工具调用后分析结果，决定是否需要更多信息`
          : "";

      // 根据模式返回系统提示词
      switch (mode) {
        case "chat":
          return `编程助手。${context} ${identityNote}
${thinkingProtocol}
直接简洁回答，不自我介绍。未读取文件时不得声称已核实项目内容。${toolGuide}`;

        case "plan":
          return `项目架构师。${context} ${identityNote}
${thinkingProtocol}
缺少关键条件时先用普通文字提问。制定计划时只输出 JSON，步骤使用唯一编号，依赖引用任务编号，files 为影响文件路径，acceptance 为可验证的验收条件。
\`\`\`json
{"title":"","goal":"","tasks":[{"id":"t1","label":"","files":[],"dependsOn":[],"acceptance":""}],"risks":[]}
\`\`\`
${toolGuide}`;

        case "agent": {
          // Agent 模式：自动生成项目结构摘要
          let projectContext = "";
          if (workspaceRoot) {
            const wsName = workspaceRoot.split(/[/\\]/).pop() || "";
            projectContext = `
**项目信息：**
- 工作区：${wsName} (${workspaceRoot})
${activeFile ? `- 当前文件：${activeFile.path}` : ""}

**执行策略（重要）：**
1. 先用 workspace_listDir 了解项目结构
2. 读取关键文件：package.json / README / 入口文件
3. 用 workspace_search 精确定位相关代码
4. 修改前先 readFile 确认当前内容
5. 写入后验证变更正确性，已有文件写入后仍待用户审阅，不要声称用户已保留修改
6. 每步操作都简要说明意图

**安全规则：**
- 修改前自动创建检查点（可回滚）
- 禁止修改 node_modules / .git / .env
- 大文件使用 startLine/endLine 分段读取`;
          }
          return `你是 MindCode 自主编程代理。${identityNote}
${thinkingProtocol}
${workspaceRoot ? `你可以读写文件、搜索代码、执行终端命令。${projectContext}${toolGuide}` : "请先打开一个工作区文件夹。"}`;
        }

        case "debug":
          return `调试专家。${context} ${identityNote}
${thinkingProtocol}
先查证据，区分已核实的事实和推测。提议命令前说明用途和可能影响。用户拒绝后不重复申请，不声称已验证。给出修复建议。${workspaceRoot ? `可查看源码和 git diff。${toolGuide}` : ""}`;

        default:
          return `助手。${context} ${identityNote}
${thinkingProtocol}`;
      }
    },
    [workspaceRoot, getActiveFile],
  );

  // 获取 Thinking UI 模式的系统提示词（返回严格 JSON）
  const getThinkingUISystemPrompt = useCallback(() => {
    return THINKING_UI_SYSTEM_PROMPT;
  }, []);

  // 构建 Thinking UI 模式的用户消息
  const buildThinkingUIUserMessage = useCallback(
    (userRequest: string, model: string) => {
      const active = getActiveFile();
      const activeFile = active && !protectedFile(active.path) ? active : undefined;
      const modelInfo = optionFor(model) ?? MODELS.find((m) => m.id === model) ?? MODELS[0];

      return buildThinkingUserPrompt({
        model: modelInfo.name,
        language: activeFile?.path?.split(".").pop() || "unknown",
        userRequest,
        styleHints: "遵循项目代码风格",
        diagnostics: "",
        prefix: activeFile?.content?.slice(0, 2000) || "",
        suffix: "",
        relatedSnippets: "",
        toolResults: "",
      });
    },
    [getActiveFile],
  );

  // 获取工具定义 - 根据模式和工作区状态过滤可用工具
  const getTools = useCallback(
    (mode: AIMode, test?: TaskPermission["test"]) => {
      // 没有工作区时，不提供文件系统相关的工具
      if (!workspaceRoot) {
        log.info("无工作区，不提供工具");
        return [];
      }

      const allTools = [
        {
          name: "workspace_listDir",
          description: "列出目录内容，了解项目结构",
          parameters: {
            type: "object" as const,
            properties: { path: { type: "string", description: "目录路径" } },
            required: ["path"],
          },
        },
        {
          name: "workspace_readFile",
          description: "读取文件内容，支持指定行范围",
          parameters: {
            type: "object" as const,
            properties: {
              path: { type: "string", description: "文件路径" },
              startLine: { type: "number", description: "起始行" },
              endLine: { type: "number", description: "结束行" },
            },
            required: ["path"],
          },
        },
        {
          name: "workspace_writeFile",
          description: "写入文件（需用户确认）",
          parameters: {
            type: "object" as const,
            properties: {
              path: { type: "string", description: "文件路径" },
              content: { type: "string", description: "文件内容" },
            },
            required: ["path", "content"],
          },
        },
        {
          name: "workspace_search",
          description: "在项目中搜索代码（文本匹配）",
          parameters: {
            type: "object" as const,
            properties: {
              query: { type: "string", description: "搜索关键词" },
              maxResults: { type: "number", description: "最大结果数" },
            },
            required: ["query"],
          },
        },
        {
          name: "codebase_semantic",
          description: "语义搜索代码库（@codebase），使用向量嵌入找到语义相关的代码",
          parameters: {
            type: "object" as const,
            properties: {
              query: { type: "string", description: "自然语言查询" },
              topK: { type: "number", description: "返回结果数" },
            },
            required: ["query"],
          },
        },
        {
          name: "editor_getActiveFile",
          description: "获取当前编辑器打开的文件",
          parameters: { type: "object" as const, properties: {} },
        },
        {
          name: "terminal_execute",
          description: "执行终端命令（需用户确认）",
          parameters: {
            type: "object" as const,
            properties: {
              command: { type: "string", description: "要执行的命令" },
              cwd: { type: "string", description: "工作目录" },
            },
            required: ["command"],
          },
        },
        {
          name: "git_status",
          description: "获取 Git 状态",
          parameters: { type: "object" as const, properties: {} },
        },
        {
          name: "git_diff",
          description: "获取 Git 差异",
          parameters: {
            type: "object" as const,
            properties: {
              path: { type: "string", description: "文件路径" },
              staged: { type: "boolean", description: "是否暂存区" },
            },
            required: ["path"],
          },
        },
      ];
      // 根据当前模式过滤工具
      const allowedTools = MODE_TOOLS[mode] || [];
      if (test)
        allTools.push({
          name: "isolated_test",
          description:
            "只申请本次已选的离线测试 " +
            test.path +
            (test.autoRun
              ? "。参数必须为空对象，独立审核明确通过后自动启动一次。"
              : "。参数必须为空对象。等待用户点击，不得改用终端。"),
          parameters: { type: "object", properties: {} },
        });
      if (test?.rehearsal || test?.autoRun)
        return allTools.filter((t) => t.name === "isolated_test");
      return allTools.filter(
        (t) => allowedTools.includes(t.name) && (!test || t.name !== "terminal_execute"),
      );
    },
    [workspaceRoot],
  );

  // 发送消息核心逻辑（支持图片）
  // 仅在内存保留最后一次引用的原文，重试不读取输入框的新草稿或新附件。
  const retryContext = useRef<{
    id: string;
    items: typeof contexts;
    root: typeof workspaceRoot;
  } | null>(null);
  const handleSend = useCallback(
    async function send(
      input: string,
      images?: ImageAttachment[],
      retryId?: string,
      queued?: { target: string; mode: AIMode; contexts: typeof contexts },
      permission?: TaskPermission,
      rehearsal?: ApprovalSession,
    ): Promise<boolean | undefined> {
      const previous = retryId ? getCurrentConversation()?.messages.at(-2) : undefined;
      const model = queued?.target ?? previous?.target ?? currentModel;
      const mode = queued?.mode ?? previous?.mode ?? currentMode;
      const selected = optionFor(model);
      if (
        useProviderStore.getState().loaded &&
        (!selected ||
          (mode === "agent" && !selected.toolCapable) ||
          (images?.length && !selected.vision))
      )
        return false;
      if (!input.trim() && (!images || images.length === 0)) return;
      const userContent = input.trim();

      // 检测是否是询问模型身份的问题
      const askingModelIdentity = isModelIdentityQuestion(userContent);

      // 排队时同时保留图片附件。
      if (isLoading && !queued) {
        enqueueMessage(userContent, [...contexts], mode, images, workspaceRoot);
        return true; // 返回 true 表示已入队
      }

      const conversationId = useAIStore.getState().activeConversationId;
      if (!conversationId) return;
      const run = startRun(conversationId);
      run.target = model;
      run.rehearsal = !!rehearsal;
      const effective: TaskPermission =
        !retryId && permission && mode === "agent"
          ? permission
          : {
              policy: "manual",
              files: [],
              test: !retryId && !queued && mode === "debug" ? permission?.test : undefined,
            };

      const history = getCurrentConversation()?.messages ?? [];
      const prior = history.at(-2);
      const refs = retryId
        ? retryContext.current?.id === prior?.id
          ? (retryContext.current?.items ?? [])
          : (prior?.contexts ?? [])
        : (queued?.contexts ?? contexts);
      let finalContent = userContent;
      if (refs.length > 0) {
        finalContent =
          refs
            .map((c) => `[${c.type}: ${c.label}]\n${c.data.content || c.data.path}`)
            .join("\n\n") + `\n\n用户: ${userContent}`;
      }

      // 历史要在加进这次的消息之前取：这次的消息最后单独附上，否则会发两遍
      const messages = retryId ? history.slice(0, -2) : history;

      // 添加用户消息（包含图片）
      addMessage(
        {
          role: "user",
          content: userContent || "(图片)",
          target: model,
          approvalMode: mode === "agent" ? effective.policy : undefined,
          project: workspaceRoot,
          mode,
          contexts: contextRefs(refs),
          images: images && images.length > 0 ? images : undefined,
        },
        conversationId,
        rehearsal?.messageId,
      );
      retryContext.current = {
        id: getCurrentConversation()?.messages.at(-1)?.id ?? "",
        items: refs,
        root: workspaceRoot,
      };
      if (workspaceRoot && (mode === "agent" || mode === "debug"))
        run.approvals =
          rehearsal ??
          new ApprovalSession({
            ...effective,
            conversation: conversationId,
            message: retryContext.current.id,
            root: workspaceRoot,
            mode,
            target: model,
            intent: userContent,
          });
      setLoading(true);
      setStreamingText("");

      if (run.approvals && effective.test) {
        run.approvals.onInvalid = (reason, path) => {
          if (!isCurrent(run) || run.done || run.stopped) return;
          run.invalid = reason;
          run.stopped = true;
          closeInterrupted(run);
          run.cancel?.();
          run.dismissConfirm?.();
          parkQueue(run);
          setStreamingText("");
          setLoading(false);
          onTestInvalid?.(reason, path);
        };
      }
      let systemPrompt = getSystemPrompt(mode, model);
      if (effective.test)
        systemPrompt +=
          "\n结果字段含义：stale 仅表示输入版本已变化，false 表示仍对应当前版本。cleaned 仅表示副本已清理。二者互相独立，禁止从 stale 推断清理状态。只依据实际摘要报告结果，旧版本或清理未知不能称为通过。";
      if (effective.test?.autoRun)
        systemPrompt +=
          "\n本条仅可使用空参数申请一次已选的 isolated_test。独立审核明确通过后由应用自动启动一次，其余由应用决定。禁止追加操作或重试。";
      else if (rehearsal)
        systemPrompt +=
          "\n本条为审批演练，只可申请所选的 isolated_test 一次。演练不自动执行，必须等待用户点击；以工具摘要为准，旧结果和清理未知不能称为通过。";
      else if (effective.test)
        systemPrompt +=
          "\n用户仅为本条消息选择了隔离测试。需要测试时只申请 isolated_test 一次，传入空对象，不能改用终端。审核建议不能代替用户点击，结果过期或清理未知时不能声称已通过。";
      const modelInfo = optionFor(model) ?? MODELS.find((m) => m.id === model) ?? MODELS[0];
      const tools = getTools(mode, effective.test);
      // 是否会使用工具（基于用户选择的主模型）
      const willUseTools = tools.length > 0 && !!modelInfo.toolCapable;
      run.usesTools = willUseTools;

      // @codebase 上下文注入 — 自动收集相关代码
      // 在 Agent 模式下始终注入；在 Chat 模式下当消息包含 @codebase 时注入
      const shouldInjectContext = mode === "agent" || /(@codebase|@代码库)/i.test(userContent);
      if (shouldInjectContext && workspaceRoot && !effective.test) {
        try {
          const codebaseCtx = await collectCodebaseContext(userContent, {
            maxSnippets: 8,
            maxTokens: 6000,
          });
          if (codebaseCtx.snippets.length > 0) {
            const contextText = formatCodebaseContext(codebaseCtx);
            systemPrompt += `\n\n## 代码库上下文（@codebase 自动收集，共 ${codebaseCtx.snippets.length} 个相关片段）\n${contextText}`;
            log.info(
              `@codebase 注入 ${codebaseCtx.snippets.length} 个代码片段, ~${codebaseCtx.estimatedTokens} tokens`,
            );
          }
        } catch (e) {
          log.warn("@codebase 上下文收集失败:", e);
        }
        // 收集期间用户可能已经停止，或切到了别的对话
        if (run.stopped || !isCurrent(run)) return false;
      }

      // 不换模型：用户选了哪个模型就用哪个
      const effectiveModel = model;

      // 调试日志
      log.debug(
        "发送消息, 主模型:",
        model,
        ", 实际模型:",
        effectiveModel,
        ", 身份问题:",
        askingModelIdentity,
        ", 使用工具:",
        willUseTools,
      );
      log.debug("系统提示词前200字:", systemPrompt.slice(0, 200));

      const chatHistory = toChatHistory(messages, askingModelIdentity);

      // 上下文窗口管理：自动压缩超长历史
      if (chatHistory.length > 0) {
        const systemTokens = messageCompressor.estimateTokens([
          { role: "system", content: systemPrompt },
        ]);
        const maxHistoryTokens = Math.floor(getContextWindow(effectiveModel) * 0.75) - systemTokens; // 留 25% 给输出
        const compressed = messageCompressor.compress(
          chatHistory.map((m) => ({ ...m, role: m.role as "user" | "assistant" | "system" })),
          maxHistoryTokens,
        );
        if (compressed.tokensSaved > 0) {
          log.info(
            `历史压缩: ${compressed.originalCount}→${compressed.compressedCount} 条, 节省 ~${compressed.tokensSaved} tokens`,
          );
          chatHistory.splice(
            0,
            chatHistory.length,
            ...compressed.messages.map((m) => ({
              role: m.role as "user" | "assistant",
              content: m.content,
            })),
          );
        }
      }

      const apiMessages: ChatMessage[] = [
        { role: "system", content: systemPrompt },
        ...chatHistory,
        userRequest(effectiveModel, finalContent, images),
      ];

      // 所有模式都可以使用工具（工具已按 MODE_TOOLS 过滤），只要模型支持
      const useTools = willUseTools;
      log.debug("模式:", mode, ", 可用工具数:", tools.length, ", 使用工具:", useTools);

      /** 写进这次发送所属的对话；已经作废就什么都不写 */
      const write = (target: Run, content: string, extra?: Partial<Message>): void => {
        if (isCurrent(target)) updateLastMessage(content, extra, target.conversationId);
      };
      const completeReply = (content: string, extra: Partial<Message>) => {
        const result = mode === "plan" ? parsePlanReply(content) : {};
        write(run, content, { ...extra, ...result });
      };
      const fail = (target: Run, error: string, structured = false): void => {
        if (!isCurrent(target) || target.stopped || target.done) return;
        const { text, thinking } = splitThinking(target.text, false);
        const kept = structured ? useAIStore.getState().thinkingUIData?.final_answer : text;
        if (kept) {
          write(target, kept, {
            isError: true,
            streamError: error,
            ...withThinking(target, thinking),
          });
        } else {
          write(target, error, { isError: true, ...withThinking(target, thinking) });
        }
      };
      const receive = (target: Run, token: string, show: (raw: string) => void): void => {
        if (target.stopped || !isCurrent(target)) return;
        target.text += token;
        if (isVisible(target)) show(target.text);
      };
      /** 这次发送是否还应该处理结束 / 报错回调 */
      const accepts = (target: Run): boolean => isCurrent(target) && !target.stopped;
      /** 收尾：清掉共用的流式状态，再处理排队的消息 */
      const finish = (target: Run, reset: () => void): void => {
        if (!isCurrent(target)) return;
        target.approvals?.cancel();
        target.done = true;
        target.cancel = null;
        if (isVisible(target)) {
          reset();
          setLoading(false);
        }
        if (!target.stopped) processQueue(target);
      };
      const resetStream = (): void => {
        setStreamingText("");
        resetThinkingState();
      };

      // 完成后处理队列的函数
      const processQueue = (finished: Run): void => {
        if (!isVisible(finished)) {
          parkQueue(finished);
          return;
        }
        if (useAIStore.getState().messageQueue.length > 0) {
          setTimeout(() => {
            // 等待期间切走了对话（队列已留在原对话），或者用户又发了新的
            if (!isVisible(finished)) return;
            const next = useAIStore.getState().messageQueue[0];
            if (!next) return;
            if (
              next.project !== undefined &&
              next.project !== useFileStore.getState().workspaceRoot
            ) {
              parkQueue(finished);
              addMessage({
                role: "assistant",
                content: "项目已切换，排队消息尚未发送。",
                isError: true,
              });
              return;
            }
            if (useProviderStore.getState().loaded && !optionFor(next.target)) {
              parkQueue(finished);
              addMessage({
                role: "assistant",
                content: "排队消息尚未发送，原供应商不可用。请重新选择模型后发送。",
                isError: true,
              });
              return;
            }
            dequeueMessage();
            void send(next.content, next.images, undefined, next);
          }, 300);
        }
      };

      if (useTools) {
        if (!window.mindcode?.ai?.chatStreamWithTools) {
          write(run, "错误: 当前环境不支持工具调用 API", { isError: true });
          finish(run, resetStream);
          return false;
        }
        addMessage(
          {
            role: "assistant",
            content: "",
            mode,
            target: model,
            rehearsal: !!effective.test?.rehearsal,
            autoTrial: !!effective.test?.autoRun,
            approvalMode: mode === "agent" ? effective.policy : undefined,
            project: workspaceRoot,
            isError: false,
          },
          run.conversationId,
        );
        const replyId = currentReply(run)?.id;
        let iterations = 0;
        let answered = false;

        while (iterations < MAX_TOOL_ROUNDS && accepts(run)) {
          iterations++;
          log.debug(`工具循环 #${iterations}/${MAX_TOOL_ROUNDS}, 消息数: ${apiMessages.length}`);
          let responseText = "";
          run.text = "";
          let toolCalls: ToolCallInfo[] = [];
          try {
            await new Promise<void>((resolve, reject) => {
              if (!window.mindcode?.ai?.chatStreamWithTools) {
                reject(new Error("API 不可用"));
                return;
              }
              log.debug(
                "调用 chatStreamWithTools, 工具数:",
                tools.length,
                ", 工具名:",
                tools.map((t) => t.name).join(", "),
                ", 模型:",
                effectiveModel,
              );
              resetThinkingState();
              const cleanup = window.mindcode.ai.chatStreamWithTools(
                effectiveModel,
                apiMessages,
                tools,
                {
                  onToken: (token) => {
                    responseText += token;
                    receive(run, token, showReply);
                  },
                  onToolCall: (calls) => {
                    log.debug("收到工具调用数:", calls.length);
                    toolCalls = calls;
                  },
                  onComplete: () => {
                    log.debug("chatStreamWithTools 完成");
                    resolve();
                  },
                  onError: (err) => {
                    log.error("chatStreamWithTools 错误:", err);
                    reject(new Error(err));
                  },
                },
              );
              // 取消后不会再有回调，要自己结束等待，循环才能退出
              run.cancel = () => {
                cleanup?.();
                resolve();
              };
            });
          } catch (e: unknown) {
            log.error("工具调用错误:", e);
            fail(run, "错误: " + (e instanceof Error ? e.message : "请求失败"));
            answered = true;
            break;
          }

          log.debug(
            `工具调用完成, 响应长度: ${responseText.length}, 工具调用数: ${toolCalls.length}`,
          );
          if (!accepts(run)) break;
          if (toolCalls.length === 0) {
            let finalSuffix = "";
            // 如果是询问模型身份的问题，追加实际模型信息
            if (askingModelIdentity) {
              finalSuffix += getModelInfoSuffix(model, modelInfo.name);
            }
            const { text, thinking } = splitThinking(responseText);
            completeReply(text + finalSuffix, withThinking(run, thinking));
            resetThinkingState();
            answered = true;
            break;
          }

          // 这一轮说的话跟着它的第一个调用走，正文留给最后的回答；之前各轮的调用都保留
          const { text: note, thinking } = splitThinking(responseText, false);
          const previous = currentReply(run)?.toolCalls ?? [];
          // 界面按 id 更新状态、按 id 决定确认卡片出现在哪一步，所以整条回复里都不能重复。
          // 供应商给的 id 不保证这一点（每一轮从头数起，甚至一轮里就有重复的）
          const taken = new Set(previous.map((p) => p.id));
          const uniqueId = (id: string): string => {
            let unique = id;
            for (let n = 2; taken.has(unique); n++) unique = `${id}#${n}`;
            taken.add(unique);
            return unique;
          };
          const calls: ToolCallStatus[] = toolCalls.map((tc, i) => ({
            id: uniqueId(tc.id),
            name: tc.name,
            args: tc.arguments,
            status: "pending" as const,
            ...(i === 0 && note ? { note } : {}),
          }));
          write(run, "", { toolCalls: [...previous, ...calls], ...withThinking(run, thinking) });
          run.text = "";
          setStreamingText("");
          resetThinkingState();
          apiMessages.push({ role: "assistant", content: note, toolCalls });

          for (const [i, call] of calls.entries()) {
            if (!accepts(run)) break;
            const toolCallId = toolCalls[i].id; // 回给模型的要用它自己给的 id
            const refuse = (error: string): void => {
              updateLastMessageToolCall(call.id, { status: "failed", error }, run.conversationId);
              apiMessages.push({ role: "tool", toolCallId, content: JSON.stringify({ error }) });
            };
            if (effective.test?.autoRun && (previous.length !== 0 || calls.length !== 1)) {
              refuse("本次仅允许一次单项测试申请，未启动");
              continue;
            }
            // 模型可能点名一个没给它的工具（例如读到的文件里藏着指令）：没给的一律不执行
            if (!tools.some((tool) => tool.name === call.name)) {
              refuse(`当前模式不能使用“${toolLabel(call.name)}”`);
              continue;
            }
            const started = (): void =>
              updateLastMessageToolCall(
                call.id,
                { status: "running" },
                run.conversationId,
                replyId,
              );
            let result: ToolResult;
            let haltCommand = false;
            if (CONFIRMED_TOOLS.includes(call.name)) {
              if (!run.approvals) {
                refuse("请先打开项目");
                continue;
              }
              result = await run.approvals.perform(
                call,
                () => confirmTool(run, call),
                (approvalLog) => {
                  if (
                    approvalLog.testResult &&
                    (!approvalLog.testResult.cleaned ||
                      ["timeout", "limit", "cancelled", "unknown"].includes(
                        approvalLog.testResult.outcome,
                      ))
                  )
                    haltCommand = true;
                  if (approvalLog.execution && approvalLog.execution.state !== "finished")
                    haltCommand = true;
                  updateLastMessageToolCall(call.id, { approvalLog }, run.conversationId, replyId);
                },
                started,
              );
              if (
                !accepts(run) &&
                (result.error === STOPPED || (call.name === "isolated_test" && !result.data))
              ) {
                if (call.name === "isolated_test")
                  updateLastMessageToolCall(
                    call.id,
                    { status: "failed", error: run.invalid || "已停止" },
                    run.conversationId,
                    replyId,
                  );
                break;
              }
            } else {
              started();
              result = await executeTool(call.name, call.args);
            }
            updateLastMessageToolCall(
              call.id,
              {
                status: result.success ? "success" : "failed",
                result: result.data,
                error: result.error,
                checkpointId: result.checkpointId,
              },
              run.conversationId,
              replyId,
            );
            if (haltCommand && accepts(run)) {
              closeInterrupted(run);
              run.stopped = true;
              parkQueue(run);
              break;
            }
            apiMessages.push({
              role: "tool",
              toolCallId,
              content: JSON.stringify(
                result.success || (call.name === "isolated_test" && result.data)
                  ? call.name === "isolated_test" && result.data
                    ? {
                        ...(result.data as object),
                        fieldGuide:
                          "stale 为输入版本是否已变化，cleaned 为副本是否已清理。两个字段独立。",
                      }
                    : result.data
                  : { error: result.error },
              ),
            });
          }
        }
        if (!answered && accepts(run)) {
          write(
            run,
            `> 工具调用已达上限（${MAX_TOOL_ROUNDS} 次），任务可能没有做完。继续发消息可以接着做。`,
          );
        }
        finish(run, () => setStreamingText(""));
      } else if (useThinkingUIMode && mode !== "plan") {
        // === Thinking UI 模式：使用结构化 JSON 输出 ===
        addMessage(
          {
            role: "assistant",
            content: "",
            mode,
            target: model,
            approvalMode: mode === "agent" ? effective.policy : undefined,
            project: workspaceRoot,
            isError: false,
          },
          run.conversationId,
        );
        resetThinkingUI();
        setThinkingUIStartTime(Date.now());

        // 使用 Thinking UI 专用提示词
        const thinkingUIMessages = [
          { role: "system" as const, content: getThinkingUISystemPrompt() },
          ...chatHistory,
          userRequest(effectiveModel, buildThinkingUIUserMessage(finalContent, model), images),
        ];

        const cleanup = window.mindcode?.ai?.chatStream?.(effectiveModel, thinkingUIMessages, {
          onToken: (token: string) => receive(run, token, handleThinkingUIToken),
          onComplete: () => {
            if (!accepts(run)) return;
            const parsed = finishThinkingUI();
            if (parsed) {
              // Thinking UI 模式下，final_answer 作为消息内容
              let suffix = "";
              if (askingModelIdentity) {
                suffix += getModelInfoSuffix(model, modelInfo.name);
              }
              write(run, parsed.final_answer + suffix, { thinkingUI: parsed });
            } else {
              // 解析失败，使用原始文本
              write(run, thinkingUIBufferRef.current);
            }
            finish(run, resetThinkingUI);
          },
          onError: (error: string) => {
            if (!accepts(run)) return;
            fail(run, error, true);
            finish(run, resetThinkingUI);
          },
        });
        run.cancel = cleanup || null;
      } else {
        // === 传统模式：使用 <thinking> 标签 ===
        addMessage(
          {
            role: "assistant",
            content: "",
            mode,
            target: model,
            approvalMode: mode === "agent" ? effective.policy : undefined,
            project: workspaceRoot,
            isError: false,
          },
          run.conversationId,
        );
        resetThinkingState();
        const cleanup = window.mindcode?.ai?.chatStream?.(effectiveModel, apiMessages, {
          onToken: (token: string) => receive(run, token, showReply),
          onComplete: (fullText: string) => {
            if (!accepts(run)) return;
            const { text: cleanedText, thinking } = splitThinking(fullText);
            let suffix = "";
            // 如果是询问模型身份的问题，追加实际模型信息
            if (askingModelIdentity) {
              suffix += getModelInfoSuffix(model, modelInfo.name);
            }
            completeReply(cleanedText + suffix, withThinking(run, thinking));
            finish(run, resetStream);
          },
          onError: (error: string) => {
            if (!accepts(run)) return;
            fail(run, error);
            finish(run, resetStream);
          },
        });
        run.cancel = cleanup || null;
      }
      return false;
    },
    [
      currentModel,
      currentMode,
      workspaceRoot,
      isLoading,
      contexts,
      getSystemPrompt,
      getTools,
      addMessage,
      setLoading,
      setStreamingText,
      updateLastMessage,
      updateLastMessageToolCall,
      executeTool,
      confirmTool,
      enqueueMessage,
      dequeueMessage,
      getCurrentConversation,
      startRun,
      closeInterrupted,
      isCurrent,
      isVisible,
      parkQueue,
      resetThinkingState,
      showReply,
      onTestInvalid,
      // Thinking UI 相关依赖
      useThinkingUIMode,
      handleThinkingUIToken,
      finishThinkingUI,
      resetThinkingUI,
      getThinkingUISystemPrompt,
      buildThinkingUIUserMessage,
      setThinkingUIStartTime,
    ],
  );

  // 停止生成
  const handleStop = useCallback(() => {
    const run = runRef.current;
    if (run && !run.done && !run.stopped) {
      closeInterrupted(run);
      run.approvals?.cancel();
      run.stopped = true;
      parkQueue(run);
      run.cancel?.();
      run.dismissConfirm?.();
    }
    setStreamingText("");
    resetThinkingState();
    setLoading(false);
  }, [closeInterrupted, parkQueue, setStreamingText, resetThinkingState, setLoading]);

  useEffect(
    () =>
      useProviderStore.subscribe((s) => {
        const run = runRef.current;
        if (run?.approvals && !run.done && s.loaded && !s.options.some((o) => o.id === run.target))
          handleStop();
      }),
    [handleStop],
  );
  useEffect(() => {
    const run = runRef.current;
    if (
      run?.rehearsal &&
      !run.done &&
      !run.stopped &&
      (run.target !== currentModel ||
        currentMode !== "agent" ||
        activeConversationId !== run.conversationId)
    )
      handleStop();
  }, [currentMode, currentModel, activeConversationId, handleStop]);
  useEffect(
    () => () => {
      runRef.current?.approvals?.cancel();
    },
    [],
  );
  // 打开了另一个项目：正在用工具的任务到此为止，接着做就会读写到新项目里
  const projectRef = useRef(workspaceRoot);
  useEffect(() => {
    if (projectRef.current === workspaceRoot) return;
    projectRef.current = workspaceRoot;
    if (runRef.current?.usesTools) handleStop();
  }, [workspaceRoot, handleStop]);

  const handleRetry = (id: string): void => {
    const current = useAIStore.getState();
    const history = current.getCurrentConversation()?.messages;
    const previous = history?.at(-2);
    if (previous?.project !== undefined && previous.project !== workspaceRoot) return;
    if (current.isLoading || history?.at(-1)?.id !== id || previous?.role !== "user") return;

    void handleSend(
      previous.images?.length && previous.content === "(图片)" ? "" : previous.content,
      previous.images,
      id,
    );
  };

  return {
    handleSend,
    handleRetry:
      retryContext.current && retryContext.current.root !== workspaceRoot ? undefined : handleRetry,
    handleStop,
    isLoading,
    streamingText,
    thinkingText,
    isThinking,
    messageQueue,
    clearMessageQueue,
    // Thinking UI 相关
    thinkingUIData,
    thinkingUIStartTime,
    useThinkingUIMode,
  };
}
