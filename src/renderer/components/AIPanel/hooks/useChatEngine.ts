/**
 * useChatEngine - AI 对话核心引擎
 * 提取自 UnifiedChatView，负责 API 调用、工具执行、消息队列处理
 * 支持 Thinking UI 模式（Cursor 风格）
 * 支持智能模型路由（自动选择 Haiku/Sonnet/Opus）
 */
import { useCallback, useRef, useEffect } from "react";
import { contextRefs } from "../contextRefs";
import { splitThinking } from "../replyText";
import { CONFIRMED_TOOLS, REJECTED, STOPPED } from "../toolSteps";
import { createNamedLogger } from "../../../utils/logger";
import type { Message } from "../../../stores";
import type {
  AIMode,
  Plan,
  ToolCallStatus,
  ThinkingUIData,
  ImageAttachment,
} from "../../../stores";
import { useAIStore } from "../../../stores";
import { useFileStore } from "../../../stores";
import { MODELS, TOOL_CAPABLE_MODELS } from "../ModelPicker";
import {
  THINKING_UI_SYSTEM_PROMPT,
  buildThinkingUserPrompt,
  parseThinkingOutput,
} from "../../../../core/ai/thinking-prompt";
import type { ToolCallInfo } from "@shared/types/ai";
import { agentToolService } from "../../../services/agentToolService";
import { collectCodebaseContext, formatCodebaseContext } from "../../../services/indexService";
import { messageCompressor } from "../../../../core/ai/messageCompressor";
import { PROVIDER_LABELS, familyOf, getModel, modelsWith } from "@shared/models/catalog";

const log = createNamedLogger("ChatEngine");

/** 模型的上下文窗口大小（token 数），来自模型目录 */
function getContextWindow(model: string): number {
  return getModel(model)?.contextWindow ?? 200000;
}

// 模式工具权限映射 - 对标 Cursor 的模式差异化设计
const MODE_TOOLS: Record<AIMode, string[]> = {
  chat: [
    "workspace_listDir",
    "workspace_readFile",
    "workspace_search",
    "codebase_semantic",
    "editor_getActiveFile",
    "git_status",
    "git_diff",
  ], // Ask: 只读 + 语义搜索
  plan: [
    "workspace_listDir",
    "workspace_readFile",
    "workspace_search",
    "codebase_semantic",
    "editor_getActiveFile",
    "git_status",
    "git_diff",
  ], // Plan: 只读
  agent: [
    "workspace_listDir",
    "workspace_readFile",
    "workspace_writeFile",
    "workspace_search",
    "codebase_semantic",
    "editor_getActiveFile",
    "terminal_execute",
    "git_status",
    "git_diff",
  ], // Agent: 完整
  debug: [
    "workspace_listDir",
    "workspace_readFile",
    "workspace_search",
    "codebase_semantic",
    "editor_getActiveFile",
    "terminal_execute",
    "git_status",
    "git_diff",
  ], // Debug: 只读+执行
};

// 支持图片/视觉的模型列表（来自模型目录）
const VISION_CAPABLE_MODELS = modelsWith("vision");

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

// 生成模型身份信息后缀
export const getModelInfoSuffix = (modelId: string, modelName: string): string => {
  const family = familyOf(modelId);
  const provider = family ? PROVIDER_LABELS[family] : "未知";
  return `\n\n---\n**模型信息**\n- 显示名称: ${modelName}\n- 实际模型: \`${modelId}\`\n- 服务商: ${provider}`;
};

interface ToolResult {
  success: boolean;
  data?: unknown;
  error?: string;
}

interface PendingConfirm {
  call: ToolCallStatus;
  resolve: (ok: boolean) => void;
}

interface ChatEngineOptions {
  onPendingConfirm: (confirm: PendingConfirm | null) => void;
}

/** 一次发送。回复只属于发起它的对话：写入都带对话 id，被切走或被新的发送取代后就作废 */
interface Run {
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
  const {
    mode,
    model,
    getCurrentConversation,
    addMessage,
    isLoading,
    setLoading,
    streamingText,
    setStreamingText,
    appendStreamingText,
    contexts,
    thinkingText,
    setThinkingText,
    appendThinkingText,
    isThinking,
    setIsThinking,
    updateLastMessage,
    updateLastMessageToolCall,
    setPlan,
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

  const startRun = useCallback((conversationId: string): Run => {
    runRef.current?.cancel?.();
    const run: Run = {
      conversationId,
      stopped: false,
      done: false,
      text: "",
      cancel: null,
      dismissConfirm: null,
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
            content: next.content,
            mode: next.mode,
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
      const { text, thinking } = splitThinking(run.text);
      const kept = text || reply.content;
      updateLastMessage(
        kept ? `${kept}\n\n[已停止]` : "[已停止]",
        {
          ...withThinking(run, thinking),
          ...(reply.toolCalls && {
            toolCalls: reply.toolCalls.map((tc) =>
              tc.status === "pending" ? { ...tc, status: "failed" as const, error: STOPPED } : tc,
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
      runRef.current = null;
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

  // Thinking 标签解析状态（传统模式）
  const thinkingStateRef = useRef({ isInThinking: false, buffer: "" });

  // Thinking UI 流式解析状态（新模式）
  const thinkingUIBufferRef = useRef("");

  // 处理流式 token，解析 <thinking> 标签
  // 核心原则：尽可能快速输出内容，只缓冲可能是标签的部分
  const handleStreamToken = useCallback(
    (token: string) => {
      const state = thinkingStateRef.current;
      state.buffer += token;

      // 调试日志
      log.debug(
        "ThinkingParser token:",
        JSON.stringify(token.slice(0, 50)),
        "isInThinking:",
        state.isInThinking,
        "bufferLen:",
        state.buffer.length,
      );

      // 循环处理 buffer 直到无法继续
      let processing = true;
      while (processing) {
        processing = false;

        if (!state.isInThinking) {
          // === 未在思考模式 ===
          const startIdx = state.buffer.indexOf("<thinking>");
          if (startIdx !== -1) {
            // 找到完整的开始标签
            log.debug("ThinkingParser >>> ENTER thinking mode");
            const before = state.buffer.slice(0, startIdx);
            if (before) appendStreamingText(before);
            state.isInThinking = true;
            setIsThinking(true);
            state.buffer = state.buffer.slice(startIdx + 10);
            processing = true;
          } else {
            // 检查是否有部分 <thinking> 标签
            // 只需要保留最后可能是标签开头的部分
            const partialMatch = state.buffer.match(
              /<(?:t(?:h(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?)?)?$/,
            );
            if (partialMatch) {
              // 有部分标签，输出前面的安全内容
              const safeEnd = state.buffer.length - partialMatch[0].length;
              if (safeEnd > 0) {
                appendStreamingText(state.buffer.slice(0, safeEnd));
                state.buffer = state.buffer.slice(safeEnd);
              }
              // 等待更多数据
            } else {
              // 没有部分标签，全部输出
              appendStreamingText(state.buffer);
              state.buffer = "";
            }
          }
        } else {
          // === 在思考模式中 ===
          const endIdx = state.buffer.indexOf("</thinking>");
          if (endIdx !== -1) {
            // 找到完整的结束标签
            log.debug("ThinkingParser <<< EXIT thinking mode, content length:", endIdx);
            const thinkContent = state.buffer.slice(0, endIdx);
            if (thinkContent) {
              log.debug("ThinkingParser appendThinkingText:", thinkContent.slice(0, 100));
              appendThinkingText(thinkContent);
            }
            state.isInThinking = false;
            setIsThinking(false);
            state.buffer = state.buffer.slice(endIdx + 11);
            processing = true;
          } else {
            // 检查是否有部分 </thinking> 标签
            const partialMatch = state.buffer.match(
              /<(?:\/(?:t(?:h(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?)?)?)?$/,
            );
            if (partialMatch) {
              // 有部分结束标签，输出前面的思考内容
              const safeEnd = state.buffer.length - partialMatch[0].length;
              if (safeEnd > 0) {
                log.debug(
                  "ThinkingParser streaming thinking (partial end):",
                  state.buffer.slice(0, safeEnd).slice(0, 50),
                );
                appendThinkingText(state.buffer.slice(0, safeEnd));
                state.buffer = state.buffer.slice(safeEnd);
              }
              // 等待更多数据
            } else {
              // 没有部分标签，全部输出为思考内容
              log.debug("ThinkingParser streaming thinking:", state.buffer.slice(0, 50));
              appendThinkingText(state.buffer);
              state.buffer = "";
            }
          }
        }
      }
    },
    [appendStreamingText, appendThinkingText, setIsThinking],
  );

  // 重置思考状态
  const resetThinkingState = useCallback(() => {
    thinkingStateRef.current = { isInThinking: false, buffer: "" };
    setThinkingText("");
    setIsThinking(false);
  }, [setThinkingText, setIsThinking]);

  // === Thinking UI 模式相关 ===

  // 处理 Thinking UI 流式 token
  const handleThinkingUIToken = useCallback(
    (token: string) => {
      thinkingUIBufferRef.current += token;
      const buffer = thinkingUIBufferRef.current;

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
        return f ? { path: f.path, content: f.content } : null;
      },
    });
  }, [workspaceRoot, getActiveFile]);

  const executeTool = useCallback(
    async (name: string, args: Record<string, unknown>): Promise<ToolResult> => {
      return await agentToolService.execute(name, args);
    },
    [],
  );

  // 工具确认 Promise
  const confirmTool = useCallback(
    (run: Run, call: ToolCallStatus): Promise<boolean> => {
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

  // 解析计划
  const parsePlan = useCallback((text: string): Plan | null => {
    const jsonMatch =
      text.match(/```json\s*([\s\S]*?)\s*```/) ||
      text.match(/\{[\s\S]*"title"[\s\S]*"tasks"[\s\S]*\}/);
    if (!jsonMatch) return null;
    try {
      const json = jsonMatch[1] || jsonMatch[0];
      const parsed = JSON.parse(json);
      return {
        id: Date.now().toString(),
        title: parsed.title || "开发计划",
        goal: parsed.goal || "",
        status: "draft",
        version: 1,
        assumptions: parsed.assumptions || [],
        risks: parsed.risks || [],
        milestones: (parsed.milestones || []).map((m: Record<string, string>, i: number) => ({
          id: m.id || `m${i}`,
          label: m.label || String(m),
          estimated: m.estimated || "",
          completed: false,
        })),
        tasks: (parsed.tasks || []).map((t: Record<string, string>, i: number) => ({
          id: t.id || `t${i}`,
          label: t.label || String(t),
          completed: false,
        })),
      };
    } catch {
      return null;
    }
  }, []);

  // 生成系统提示词 - 带可见推理协议
  const getSystemPrompt = useCallback(() => {
    const activeFile = getActiveFile();
    const modelInfo = MODELS.find((m) => m.id === model) || MODELS[0];

    // 上下文信息
    const context = workspaceRoot
      ? `[工作区: ${workspaceRoot}${activeFile ? `, 当前文件: ${activeFile.path}` : ""}]`
      : "[未打开工作区]";

    // 身份信息
    const identityNote = `(你是 ${modelInfo.name}，由 ${modelInfo.provider} 开发。仅在被问到时才说明身份。)`;

    // 可见推理协议 - 让模型输出思考过程
    const thinkingProtocol = `
### 可见推理协议
回答前，用 <thinking> 标签展示分析过程。

**格式要求：**
- 使用短句和列表（不用 Markdown 标题）
- 内容：上下文分析、边界情况、方案规划
- 不要说"让我思考"，直接开始

**示例：**
<thinking>
- 用户需求：验证邮箱的正则表达式
- 边界情况：子域名、特殊字符、TLD长度
- 方案：提供标准版和严格版两种实现
</thinking>

[正式回答]
`;

    // 工具使用指南
    const toolGuide = workspaceRoot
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
直接简洁回答，不自我介绍。${toolGuide}`;

      case "plan":
        return `项目架构师。${context} ${identityNote}
${thinkingProtocol}
分析需求，输出 JSON 计划：
\`\`\`json
{"title":"","goal":"","tasks":[{"id":"t1","label":"","files":[]}],"risks":[]}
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
5. 写入后验证变更正确性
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
分析错误根因，给出修复方案。${workspaceRoot ? `可查看源码和 git diff。${toolGuide}` : ""}`;

      default:
        return `助手。${context} ${identityNote}
${thinkingProtocol}`;
    }
  }, [mode, model, workspaceRoot, getActiveFile]);

  // 获取 Thinking UI 模式的系统提示词（返回严格 JSON）
  const getThinkingUISystemPrompt = useCallback(() => {
    return THINKING_UI_SYSTEM_PROMPT;
  }, []);

  // 构建 Thinking UI 模式的用户消息
  const buildThinkingUIUserMessage = useCallback(
    (userRequest: string) => {
      const activeFile = getActiveFile();
      const modelInfo = MODELS.find((m) => m.id === model) || MODELS[0];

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
    [model, getActiveFile],
  );

  // 获取工具定义 - 根据模式和工作区状态过滤可用工具
  const getTools = useCallback(() => {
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
    return allTools.filter((t) => allowedTools.includes(t.name));
  }, [mode, workspaceRoot]);

  // 发送消息核心逻辑（支持图片）
  const handleSend = useCallback(
    async (input: string, images?: ImageAttachment[]) => {
      if (!input.trim() && (!images || images.length === 0)) return;
      const userContent = input.trim();

      // 检测是否是询问模型身份的问题
      const askingModelIdentity = isModelIdentityQuestion(userContent);

      // 如果正在加载中，将消息加入队列（暂不支持图片队列）
      if (isLoading) {
        enqueueMessage(userContent, [...contexts], mode);
        return true; // 返回 true 表示已入队
      }

      const conversationId = useAIStore.getState().activeConversationId;
      if (!conversationId) return;
      const run = startRun(conversationId);

      let finalContent = userContent;
      if (contexts.length > 0) {
        finalContent =
          contexts
            .map((c) => `[${c.type}: ${c.label}]\n${c.data.content || c.data.path}`)
            .join("\n\n") + `\n\n用户: ${userContent}`;
      }

      // 添加用户消息（包含图片）
      addMessage({
        role: "user",
        content: userContent || "(图片)",
        mode,
        contexts: contextRefs(contexts),
        images: images && images.length > 0 ? images : undefined,
      });
      setLoading(true);
      setStreamingText("");

      const conversation = getCurrentConversation();
      const messages = conversation?.messages || [];
      let systemPrompt = getSystemPrompt();
      const modelInfo = MODELS.find((m) => m.id === model) || MODELS[0];
      const tools = getTools();

      // @codebase 上下文注入 — 自动收集相关代码
      // 在 Agent 模式下始终注入；在 Chat 模式下当消息包含 @codebase 时注入
      const shouldInjectContext = mode === "agent" || /(@codebase|@代码库)/i.test(userContent);
      if (shouldInjectContext && workspaceRoot) {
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

      // 先检查是否会使用工具（基于用户选择的主模型）
      const willUseTools = tools.length > 0 && TOOL_CAPABLE_MODELS.includes(model);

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

      // 过滤对话历史中涉及模型身份的内容，防止身份混淆
      // 当用户询问身份问题时，过滤掉所有身份相关的问答对
      const chatHistory = messages
        .filter((m) => m.role !== "system")
        .filter((m) => {
          // 如果当前问题是身份问题，过滤掉历史中所有身份相关内容
          if (askingModelIdentity) {
            // 过滤用户的身份问题
            if (m.role === "user" && isModelIdentityQuestion(m.content)) {
              log.debug("过滤身份问题:", m.content.slice(0, 30) + "...");
              return false;
            }
            // 过滤 assistant 的身份声明
            if (m.role === "assistant" && containsModelIdentity(m.content)) {
              log.debug("过滤身份回答:", m.content.slice(0, 50) + "...");
              return false;
            }
          } else {
            // 非身份问题时，仍然过滤掉以身份声明开头的消息（防止污染）
            if (m.role === "assistant" && containsModelIdentity(m.content)) {
              log.debug("过滤身份消息:", m.content.slice(0, 50) + "...");
              return false;
            }
          }
          return true;
        })
        .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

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

      // 构建 API 消息，支持图片（Claude Vision API 格式）
      type VisionBlock =
        | { type: "image"; source: { type: "base64"; media_type: string; data: string } }
        | { type: "text"; content: string };
      let userMessageContent: string | VisionBlock[] = finalContent;
      const supportsVision = VISION_CAPABLE_MODELS.includes(effectiveModel);

      if (images && images.length > 0) {
        if (!supportsVision) {
          // 模型不支持图片，添加提示信息
          log.warn("当前模型不支持图片:", effectiveModel);
          userMessageContent = `[注意：当前模型 ${effectiveModel} 不支持图片识别，图片已忽略]\n\n${finalContent}`;
        } else {
          // 使用 Claude Vision API 格式: content 是数组
          userMessageContent = [
            ...images.map((img) => ({
              type: "image" as const,
              source: {
                type: "base64" as const,
                media_type: img.mimeType,
                data: img.data.replace(/^data:image\/\w+;base64,/, ""), // 移除 data URL 前缀
              },
            })),
            { type: "text" as const, content: finalContent || "请描述这张图片" },
          ];
        }
      }
      // Vision API 的 content 可以是 string | VisionBlock[]，但 IPC 层统一序列化，安全断言
      type APIMessage = {
        role: "system" | "user" | "assistant" | "tool";
        content: string;
        toolCalls?: ToolCallInfo[];
        toolCallId?: string;
      };
      const apiMessages: APIMessage[] = [
        { role: "system", content: systemPrompt },
        ...chatHistory,
        { role: "user", content: userMessageContent as string },
      ];

      // 所有模式都可以使用工具（工具已按 MODE_TOOLS 过滤），只要模型支持
      // 注意：这里用 effectiveModel 检查，因为路由后的模型也需要支持工具
      const useTools = willUseTools && TOOL_CAPABLE_MODELS.includes(effectiveModel);
      // 只有 Agent 和 Debug 模式下的危险操作需要确认
      const requiresConfirm = mode === "agent" || mode === "debug" ? CONFIRMED_TOOLS : [];
      log.debug("模式:", mode, ", 可用工具数:", tools.length, ", 使用工具:", useTools);

      /** 写进这次发送所属的对话；已经作废就什么都不写 */
      const write = (target: Run, content: string, extra?: Partial<Message>): void => {
        if (isCurrent(target)) updateLastMessage(content, extra, target.conversationId);
      };
      const receive = (target: Run, token: string, show: (token: string) => void): void => {
        if (target.stopped || !isCurrent(target)) return;
        target.text += token;
        if (isVisible(target)) show(token);
      };
      /** 这次发送是否还应该处理结束 / 报错回调 */
      const accepts = (target: Run): boolean => isCurrent(target) && !target.stopped;
      /** 收尾：清掉共用的流式状态，再处理排队的消息 */
      const finish = (target: Run, reset: () => void): void => {
        if (!isCurrent(target)) return;
        target.done = true;
        target.cancel = null;
        if (isVisible(target)) {
          reset();
          setLoading(false);
        }
        processQueue(target);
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
            const nextMsg = dequeueMessage();
            if (!nextMsg) return;
            const queued = startRun(finished.conversationId);
            addMessage({
              role: "user",
              content: nextMsg.content,
              mode: nextMsg.mode,
              contexts: contextRefs(nextMsg.contexts),
            });
            setLoading(true);
            setStreamingText("");

            const newSystemPrompt = getSystemPrompt();
            const currentConv = getCurrentConversation();
            // 队列消息也需要检测是否是身份问题
            const queueAskingIdentity = isModelIdentityQuestion(nextMsg.content);
            // 过滤对话历史中涉及模型身份的内容
            const newChatHistory =
              currentConv?.messages
                .filter((m) => m.role !== "system")
                .filter((m) => {
                  if (queueAskingIdentity) {
                    if (m.role === "user" && isModelIdentityQuestion(m.content)) return false;
                    if (m.role === "assistant" && containsModelIdentity(m.content)) return false;
                  } else {
                    if (m.role === "assistant" && containsModelIdentity(m.content)) return false;
                  }
                  return true;
                })
                .map((m) => ({ role: m.role as "user" | "assistant", content: m.content })) || [];
            let queueFinalContent = nextMsg.content;
            if (nextMsg.contexts.length > 0) {
              queueFinalContent =
                nextMsg.contexts
                  .map((c) => `[${c.type}: ${c.label}]\n${c.data.content || c.data.path}`)
                  .join("\n\n") + `\n\n用户: ${nextMsg.content}`;
            }
            const queueApiMessages: APIMessage[] = [
              { role: "system", content: newSystemPrompt },
              ...newChatHistory,
              { role: "user", content: queueFinalContent },
            ];

            addMessage({ role: "assistant", content: "", mode: nextMsg.mode, isError: false });
            resetThinkingState();
            // 队列消息也使用智能路由后的模型
            const cleanup = window.mindcode?.ai?.chatStream?.(effectiveModel, queueApiMessages, {
              onToken: (token: string) => receive(queued, token, handleStreamToken),
              onComplete: (fullText: string) => {
                if (!accepts(queued)) return;
                const { text, thinking } = splitThinking(fullText);
                write(queued, text, withThinking(queued, thinking));
                finish(queued, resetStream);
              },
              onError: (error: string) => {
                if (!accepts(queued)) return;
                write(queued, error, { isError: true });
                finish(queued, resetStream);
              },
            });
            queued.cancel = cleanup || null;
          }, 300);
        }
      };

      if (useTools) {
        if (!window.mindcode?.ai?.chatStreamWithTools) {
          write(run, "错误: 当前环境不支持工具调用 API", { isError: true });
          finish(run, resetStream);
          return false;
        }
        addMessage({ role: "assistant", content: "", mode, isError: false }, run.conversationId);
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
                    receive(run, token, handleStreamToken);
                  },
                  onToolCall: (calls) => {
                    log.debug("收到工具调用:", calls);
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
            write(run, `错误: ${e instanceof Error ? e.message : "请求失败"}`, {
              isError: true,
            });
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
            write(run, text + finalSuffix, withThinking(run, thinking));
            resetThinkingState();
            answered = true;
            break;
          }

          // 这一轮说的话跟着它的第一个调用走，正文留给最后的回答；之前各轮的调用都保留
          const { text: note, thinking } = splitThinking(responseText);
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
            if (requiresConfirm.includes(call.name)) {
              const confirmed = await confirmTool(run, call);
              if (!accepts(run)) break; // 等待确认时切走了，状态已经标好
              if (!confirmed) {
                updateLastMessageToolCall(
                  call.id,
                  { status: "failed", error: REJECTED },
                  run.conversationId,
                );
                apiMessages.push({
                  role: "tool",
                  toolCallId,
                  content: JSON.stringify({ error: REJECTED }),
                });
                continue;
              }
            }
            updateLastMessageToolCall(call.id, { status: "running" }, run.conversationId);
            const result = await executeTool(call.name, call.args);
            updateLastMessageToolCall(
              call.id,
              {
                status: result.success ? "success" : "failed",
                result: result.data,
                error: result.error,
              },
              run.conversationId,
            );
            apiMessages.push({
              role: "tool",
              toolCallId,
              content: JSON.stringify(result.success ? result.data : { error: result.error }),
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
      } else if (useThinkingUIMode) {
        // === Thinking UI 模式：使用结构化 JSON 输出 ===
        addMessage({ role: "assistant", content: "", mode, isError: false }, run.conversationId);
        resetThinkingUI();
        setThinkingUIStartTime(Date.now());

        // 使用 Thinking UI 专用提示词
        const thinkingUIMessages = [
          { role: "system" as const, content: getThinkingUISystemPrompt() },
          ...chatHistory,
          { role: "user" as const, content: buildThinkingUIUserMessage(finalContent) },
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
            write(run, error, { isError: true });
            finish(run, resetThinkingUI);
          },
        });
        run.cancel = cleanup || null;
      } else {
        // === 传统模式：使用 <thinking> 标签 ===
        addMessage({ role: "assistant", content: "", mode, isError: false }, run.conversationId);
        resetThinkingState();
        const cleanup = window.mindcode?.ai?.chatStream?.(effectiveModel, apiMessages, {
          onToken: (token: string) => receive(run, token, handleStreamToken),
          onComplete: (fullText: string) => {
            if (!accepts(run)) return;
            const { text: cleanedText, thinking } = splitThinking(fullText);
            const plan = mode === "plan" ? parsePlan(cleanedText) : null;
            let suffix = "";
            // 如果是询问模型身份的问题，追加实际模型信息
            if (askingModelIdentity) {
              suffix += getModelInfoSuffix(model, modelInfo.name);
            }
            write(run, cleanedText + suffix, {
              ...(plan ? { plan } : {}),
              ...withThinking(run, thinking),
            });
            if (plan && isVisible(run)) setPlan(plan);
            finish(run, resetStream);
          },
          onError: (error: string) => {
            if (!accepts(run)) return;
            write(run, error, { isError: true });
            finish(run, resetStream);
          },
        });
        run.cancel = cleanup || null;
      }
      return false;
    },
    [
      model,
      mode,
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
      parsePlan,
      setPlan,
      enqueueMessage,
      dequeueMessage,
      getCurrentConversation,
      startRun,
      isCurrent,
      isVisible,
      parkQueue,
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
      run.stopped = true;
      run.cancel?.();
      run.dismissConfirm?.();
    }
    setStreamingText("");
    resetThinkingState();
    setLoading(false);
  }, [closeInterrupted, setStreamingText, resetThinkingState, setLoading]);

  return {
    handleSend,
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
