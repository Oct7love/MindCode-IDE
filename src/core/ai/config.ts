// AI 服务配置
import { OFFICIAL } from "../../shared/models/providers";
import { DEFAULT_CHAT_MODEL, DEFAULT_GPT_MODEL } from "../../shared/models/catalog";

export interface AIProviderSettings {
  apiKey: string;
  baseUrl: string;
  model: string;
}
export interface AIConfig {
  claude: AIProviderSettings;
  openai: AIProviderSettings;
}

// 默认 Base URL 配置 —— 一律指向各厂商官方端点，与 .env.example 保持一致。
// 安全默认（secure by default）：不设置任何 MINDCODE_*_BASE_URL 时，API Key 与
// 请求内容（含用户源代码）只会发往官方端点，绝不经任何第三方中转。
// 如需使用自建/第三方中转，必须由用户显式设置对应的 MINDCODE_*_BASE_URL 环境变量。
export const DEFAULT_BASE_URLS: Record<keyof AIConfig, string> = {
  claude: OFFICIAL.anthropic,
  openai: OFFICIAL.openai,
};

// 默认模型配置（来自模型目录）
const DEFAULT_MODELS: Record<keyof AIConfig, string> = {
  claude: DEFAULT_CHAT_MODEL,
  openai: DEFAULT_GPT_MODEL,
};

/** 安全读取环境变量，避免在日志中泄露 */
function getEnvVar(key: string, fallback: string = ""): string {
  return process.env[key] || fallback;
}

// 默认配置 - API Key 仅从环境变量读取（.env），源码中不存储任何密钥
export const defaultAIConfig: AIConfig = {
  claude: {
    apiKey: getEnvVar("MINDCODE_CLAUDE_API_KEY"),
    baseUrl: getEnvVar("MINDCODE_CLAUDE_BASE_URL", DEFAULT_BASE_URLS.claude),
    model: DEFAULT_MODELS.claude,
  },
  openai: {
    apiKey: getEnvVar("MINDCODE_OPENAI_API_KEY"),
    baseUrl: getEnvVar("MINDCODE_OPENAI_BASE_URL", DEFAULT_BASE_URLS.openai),
    model: DEFAULT_MODELS.openai,
  },
};

/** 验证指定 provider 是否已配置 API Key */
export function isProviderConfigured(provider: keyof AIConfig): boolean {
  return !!defaultAIConfig[provider].apiKey;
}

/** 获取所有已配置的 provider 列表 */
export function getConfiguredProviders(): (keyof AIConfig)[] {
  return (Object.keys(defaultAIConfig) as (keyof AIConfig)[]).filter(isProviderConfigured);
}

/** 获取 provider 配置（隐藏 API Key 细节，用于日志/调试） */
export function getProviderSafeInfo(provider: keyof AIConfig): {
  configured: boolean;
  baseUrl: string;
  model: string;
} {
  const config = defaultAIConfig[provider];
  return { configured: !!config.apiKey, baseUrl: config.baseUrl, model: config.model };
}
