/**
 * 模型目录：全应用唯一的模型清单。主进程和渲染进程都从这里读，别处不得写死模型名
 * （由 src/test/unit/shared/no-stray-model-ids.test.ts 强制）。
 *
 * 核对日期 2026-12-28，选取适用于 IDE 对话的通用型号。
 * https://platform.claude.com/docs/en/models/overview
 * https://developers.openai.com/api/docs/models
 * https://api-docs.deepseek.com/quick_start/pricing
 * https://aistudio.google.com/docs/models
 * capabilities 仅表示 MindCode 已接通的功能。中转站还须匹配所选协议。
 */

export type ModelFamily = "claude" | "gpt" | "deepseek" | "gemini";

export interface CatalogModel {
  /** 发给接口的模型名 */
  id: string;
  family: ModelFamily;
  /** 界面显示名 */
  label: string;
  desc: string;
  contextWindow: number;
  maxOutput: number;
  capabilities: { tools: boolean; vision: boolean };
}

const MULTIMODAL = { tools: true, vision: true } as const;

// Gemini 取同步请求的默认输出上限，不使用长输出扩展。
const GEMINI = {
  family: "gemini",
  contextWindow: 1_048_576,
  maxOutput: 65_536,
  capabilities: MULTIMODAL,
} as const;
const DEEPSEEK = {
  family: "deepseek",
  contextWindow: 1_000_000,
  maxOutput: 384_000,
  capabilities: MULTIMODAL,
} as const;

export const MODEL_CATALOG: readonly CatalogModel[] = [
  {
    id: "claude-fable-5-2",
    family: "claude",
    label: "Claude Fable 5.2",
    desc: "深度推理与长时间多步任务",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
  {
    id: "claude-opus-5-6",
    family: "claude",
    label: "Claude Opus 5.6",
    desc: "复杂编码与长任务",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
  {
    id: "claude-sonnet-5-6",
    family: "claude",
    label: "Claude Sonnet 5.6",
    desc: "日常编码，速度与能力均衡",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
  {
    id: "claude-haiku-5-5",
    family: "claude",
    label: "Claude Haiku 5.5",
    desc: "最快、最省",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
  {
    id: "gpt-6.3-astra",
    family: "gpt",
    label: "GPT-6.3 Astra",
    desc: "OpenAI 旗舰，复杂推理与编码",
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
  {
    id: "gpt-6.2-sol",
    family: "gpt",
    label: "GPT-6.2 Sol",
    desc: "智能与成本均衡",
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
  {
    id: "gpt-6.1-terra",
    family: "gpt",
    label: "GPT-6.1 Terra",
    desc: "快速推理与写作",
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
  {
    id: "gpt-6-luna",
    family: "gpt",
    label: "GPT-6 Luna",
    desc: "低价、大批量",
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
  {
    ...DEEPSEEK,
    id: "deepseek-v4-pro",
    label: "DeepSeek V4 Pro",
    desc: "支持 Agent，不支持图片",
    capabilities: { tools: true, vision: false },
  },
  { ...DEEPSEEK, id: "deepseek-flash", label: "DeepSeek V4.1 Flash", desc: "快速对话与日常编码" },
  { ...GEMINI, id: "gemini-4-carbon", label: "Gemini 4 Carbon", desc: "复杂工程与推理" },
  { ...GEMINI, id: "gemini-4-neon", label: "Gemini 4 Neon", desc: "快速处理复杂任务" },
  { ...GEMINI, id: "gemini-helium", label: "Gemini Helium", desc: "低延迟对话" },
  { ...GEMINI, id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", desc: "日常编码" },
];

// 旧账号继续使用明确选过的版本。旧型号只参与解析，不进入新账号的默认目录。
const legacyModels: readonly CatalogModel[] = [
  {
    id: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    family: "claude",
    desc: "旧版，保留已有选择",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
  {
    id: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    family: "claude",
    desc: "旧版，保留已有选择",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: MULTIMODAL,
  },
];
export const PREVIOUS_MODELS: ReadonlyMap<string, string> = new Map([
  ["claude-opus-5-6", "claude-opus-5-5"],
  ["claude-sonnet-5-6", "claude-sonnet-5-5"],
]);

/** 聊天和 Agent 的默认模型 */
export const DEFAULT_CHAT_MODEL = "claude-sonnet-5-6";
/** 提交信息等小任务用的快模型 */
export const DEFAULT_FAST_MODEL = "claude-haiku-5-5";
/** OpenAI 供应商的默认模型 */
export const DEFAULT_GPT_MODEL = "gpt-6.2-sol";

/**
 * 默认输出上限。Claude 5.x 的思考 token 也计入 max_tokens，
 * 旧默认值 4096 可能只够思考、不出正文。
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 32000;

export const DEVELOPERS: Record<ModelFamily, string> = {
  claude: "Anthropic",
  gpt: "OpenAI",
  deepseek: "DeepSeek",
  gemini: "Google",
};
export const PROVIDER_LABELS: Record<ModelFamily, string> = {
  claude: "Anthropic 官方",
  gpt: "OpenAI 官方",
  deepseek: "DeepSeek 官方",
  gemini: "Gemini 官方",
};

export const PROVIDER_NAMES = {
  claude: "claude",
  gpt: "openai",
  deepseek: "deepseek",
  gemini: "gemini",
} as const satisfies Record<ModelFamily, string>;

export function getModel(id: string): CatalogModel | undefined {
  return MODEL_CATALOG.find((m) => m.id === id) ?? legacyModels.find((m) => m.id === id);
}

/** 只认目录里的模型；查不到返回 undefined */
export function familyOf(id: string): ModelFamily | undefined {
  return getModel(id)?.family;
}

/** 已保存的模型 ID 若不在目录里（旧型号、已删除的供应商），换成默认模型 */
export function resolveModelId(id: string | null | undefined): string {
  return id && getModel(id) ? id : DEFAULT_CHAT_MODEL;
}

export function modelsWith(cap: "tools" | "vision"): string[] {
  return MODEL_CATALOG.filter((m) => m.capabilities[cap]).map((m) => m.id);
}

/** 行内补全是否开放。第一期关闭（用户决定“先不做”），以后单独设计 */
export function isInlineCompletionAvailable(): boolean {
  return false;
}
