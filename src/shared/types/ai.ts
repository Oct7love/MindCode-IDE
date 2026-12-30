// AI 服务相关类型定义

export type AIProviderType = "claude" | "openai";

export interface AIProviderConfig {
  apiKey: string;
  baseUrl?: string;
  model: string;
  maxTokens?: number;
  temperature?: number;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: { mimeType: string; data: string }[];
  toolCalls?: ToolCallInfo[];
  toolCallId?: string;
}

export interface ToolSchema {
  name: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] };
}

export interface ToolCallInfo {
  /** 本轮供应商上下文的临时引用，原始响应仅留在主进程。 */
  roundId?: string;
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolCallbacks extends StreamCallbacks {
  onToolCall: (calls: ToolCallInfo[]) => void;
}

export interface StreamCallbacks {
  /** 需要完整纯文本的调用方可选择拒绝截断、工具输出或缺少结束标记的流。 */
  onIncomplete?: () => void;
  onToken: (token: string) => void;
  onThinking?: (token: string) => void; // 思考过程回调
  onThinkingComplete?: () => void; // 思考完成回调
  onComplete: (fullText: string) => void;
  onError: (error: Error) => void;
  signal?: AbortSignal;
}

export interface AIProvider {
  name: AIProviderType;
  displayName: string;
  models: ModelInfo[];
  supportsTools?: boolean; // 是否支持 Anthropic/OpenAI tools API
  chat(messages: ChatMessage[]): Promise<string>;
  chatStream(messages: ChatMessage[], callbacks: StreamCallbacks): Promise<void>;
  chatWithTools?(
    messages: ChatMessage[],
    tools: ToolSchema[],
    callbacks: ToolCallbacks,
  ): Promise<void>;
  countTokens(text: string): number;
  setModel(model: string): AIProvider; // 运行时设置模型
  /** 是否已配置 API Key；未实现视为已配置 */
  isConfigured?(): boolean;
}

export interface ModelInfo {
  id: string;
  name: string;
  contextWindow: number;
  inputPrice: number; // 每百万 token 价格（美元）
  outputPrice: number;
}

export interface AIRequestOptions {
  provider: AIProviderType;
  model?: string;
  maxTokens?: number;
  temperature?: number;
  systemPrompt?: string;
}
