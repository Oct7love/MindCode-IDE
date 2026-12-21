import type {
  AIProvider,
  ChatMessage,
  StreamCallbacks,
  ModelInfo,
  AIProviderConfig,
} from "@shared/types/ai";
import { countTokens as tiktokenCount } from "../tokenizer";
import { DEFAULT_MAX_OUTPUT_TOKENS } from "../../../shared/models/catalog";

export abstract class BaseAIProvider implements AIProvider {
  abstract name: "claude" | "openai";
  abstract displayName: string;
  abstract models: ModelInfo[];
  supportsTools: boolean = true; // 默认支持 tools，子类可覆盖

  protected config: AIProviderConfig;
  private runtimeModel: string | null = null;

  constructor(config: AIProviderConfig) {
    this.config = config;
  }

  // 运行时设置模型（用于动态切换）
  setModel(model: string): this {
    this.runtimeModel = model;
    return this;
  }

  abstract chat(messages: ChatMessage[]): Promise<string>;
  abstract chatStream(messages: ChatMessage[], callbacks: StreamCallbacks): Promise<void>;

  // 使用 tiktoken 进行准确的 token 计算
  countTokens(text: string): number {
    return tiktokenCount(text, this.getModel());
  }

  protected getModel(): string {
    return this.runtimeModel || this.config.model || this.models[0].id;
  }

  /** 是否已配置 API Key */
  isConfigured(): boolean {
    return !!this.config.apiKey;
  }

  protected getMaxTokens(): number {
    return this.config.maxTokens || DEFAULT_MAX_OUTPUT_TOKENS;
  }
}
