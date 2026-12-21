/**
 * 模型目录：全应用唯一的模型清单。主进程和渲染进程都从这里读，别处不得写死模型名
 * （由 src/test/unit/shared/no-stray-model-ids.test.ts 强制）。
 *
 * 型号与参数核对日期：2026-12-21，来源：
 * - Claude: https://platform.claude.com/docs/en/about-claude/models/overview
 * - GPT:    https://developers.openai.com/api/docs/models （各型号页）
 *
 * capabilities 表示“应用当前能否这样用”，不是模型本身的能力。
 * GPT 的 tools / vision 为 false：GPT-6 系列的工具调用必须走 Responses API，
 * 现有 openai.ts 只实现了 Chat Completions，图片输入的格式转换也未实现。
 * 详见 docs/superpowers/specs/2026-12-21-model-providers-design.md 第 8.2 节。
 */

export type ModelFamily = "claude" | "gpt";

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

const CLAUDE = { tools: true, vision: true } as const;
const GPT = { tools: false, vision: false } as const;

export const MODEL_CATALOG: readonly CatalogModel[] = [
  {
    id: "claude-fable-5-2",
    family: "claude",
    label: "Claude Fable 5.2",
    desc: "最强，适合最难的任务",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: CLAUDE,
  },
  {
    id: "claude-opus-5-5",
    family: "claude",
    label: "Claude Opus 5.5",
    desc: "复杂编码与长任务",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: CLAUDE,
  },
  {
    id: "claude-sonnet-5-5",
    family: "claude",
    label: "Claude Sonnet 5.5",
    desc: "日常编码，速度与能力均衡",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: CLAUDE,
  },
  {
    id: "claude-haiku-5-5",
    family: "claude",
    label: "Claude Haiku 5.5",
    desc: "最快、最省",
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    capabilities: CLAUDE,
  },
  {
    id: "gpt-6.3-astra",
    family: "gpt",
    label: "GPT-6.3 Astra",
    desc: "OpenAI 旗舰，复杂推理与编码",
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    capabilities: GPT,
  },
  {
    id: "gpt-6.2-sol",
    family: "gpt",
    label: "GPT-6.2 Sol",
    desc: "智能与成本均衡",
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    capabilities: GPT,
  },
  {
    id: "gpt-6-luna",
    family: "gpt",
    label: "GPT-6 Luna",
    desc: "低价、大批量",
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    capabilities: GPT,
  },
];

/** 聊天和 Agent 的默认模型 */
export const DEFAULT_CHAT_MODEL = "claude-sonnet-5-5";
/** 提交信息等小任务用的快模型 */
export const DEFAULT_FAST_MODEL = "claude-haiku-5-5";
/** OpenAI 供应商的默认模型 */
export const DEFAULT_GPT_MODEL = "gpt-6.2-sol";

/**
 * 默认输出上限。Claude 5.x 的思考 token 也计入 max_tokens，
 * 旧默认值 4096 可能只够思考、不出正文。
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 32000;

/** 系列对应的供应商显示名（第一期只有官方两家，供应商来自环境变量） */
export const PROVIDER_LABELS: Record<ModelFamily, string> = {
  claude: "Anthropic 官方",
  gpt: "OpenAI 官方",
};

/** 系列对应的主进程供应商键 */
export const PROVIDER_NAMES: Record<ModelFamily, "claude" | "openai"> = {
  claude: "claude",
  gpt: "openai",
};

export function getModel(id: string): CatalogModel | undefined {
  return MODEL_CATALOG.find((m) => m.id === id);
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
