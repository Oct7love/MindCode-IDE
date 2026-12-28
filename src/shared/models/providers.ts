import { getModel, MODEL_CATALOG, PROVIDER_LABELS, type ModelFamily } from "./catalog";

export const TYPES = {
  anthropic: PROVIDER_LABELS.claude,
  openai: PROVIDER_LABELS.gpt,
  deepseek: PROVIDER_LABELS.deepseek,
  gemini: PROVIDER_LABELS.gemini,
  relay: "中转站",
} as const;
export const OFFICIAL = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
};
export type Format = "anthropic" | "openai";
export const OFFICIAL_FAMILY = {
  anthropic: "claude",
  openai: "gpt",
  deepseek: "deepseek",
  gemini: "gemini",
} as const satisfies Record<keyof typeof OFFICIAL, ModelFamily>;
export interface ProviderConfig {
  name: string;
  kind: keyof typeof TYPES;
  format: Format;
  baseUrl: string;
  enabled: boolean;
  models: { id: string; enabled: boolean }[];
}
export interface ProviderView extends ProviderConfig {
  id: string;
  revision: string;
  last4: string;
  readOnly?: boolean;
}
export interface ProviderDraft extends ProviderConfig {
  id?: string;
  revision?: string;
  apiKey?: string;
}
export interface ModelOption {
  id: string;
  model: string;
  name: string;
  family: ModelFamily;
  desc: string;
  provider: string;
  providerId: string;
  host: string;
  toolCapable: boolean;
  vision: boolean;
}

export function defaultFormat(kind: ProviderConfig["kind"]): Format {
  return kind === "relay" || kind === "anthropic" ? "anthropic" : "openai";
}
export function initialProvider(kind: ProviderConfig["kind"]): ProviderConfig {
  return {
    kind,
    format: defaultFormat(kind),
    name: TYPES[kind],
    baseUrl: kind === "relay" ? "" : OFFICIAL[kind],
    enabled: true,
    models:
      kind === "relay"
        ? []
        : MODEL_CATALOG.filter((m) => m.family === OFFICIAL_FAMILY[kind]).map(({ id }) => ({
            id,
            enabled: true,
          })),
  };
}

export function familyFor(id: string): ModelFamily | undefined {
  return /^(claude|gpt|deepseek|gemini)-[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,159}$/.exec(id)?.[1] as
    | ModelFamily
    | undefined;
}

export function normalizeUrl(input: string, format: Format): string {
  const value = input.trim();
  if (
    !/^https?:\/\/[^/]/i.test(value) ||
    /[?#\\\s]/.test(value) ||
    value.split("/")[2]?.includes("@")
  )
    return "";
  try {
    const url = new URL(value);
    if (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      return "";
    const base = url.href.replace(/\/+$/, "");
    return format === "anthropic" ? base.replace(/\/v1$/, "") : base;
  } catch {
    return "";
  }
}

export function providerOptions(rows: ProviderView[]): ModelOption[] {
  return rows
    .filter((p) => p.enabled)
    .flatMap((p) =>
      p.models
        .filter((m) => m.enabled)
        .map(({ id }) => {
          const entry = getModel(id);
          const family = entry?.family ?? familyFor(id)!;
          const nativeClaude = family === "claude" && p.format === "anthropic";
          // 仅已知型号且协议匹配时开放。未知中转型号保持原有能力。
          const compatible = family !== "claude" && p.format === "openai" ? entry : undefined;
          const toolCapable = nativeClaude || !!compatible?.capabilities.tools;
          const vision = nativeClaude || !!compatible?.capabilities.vision;
          return {
            id: [p.id, p.revision, id].join("::"),
            model: id,
            provider: p.name,
            providerId: p.id,
            host: new URL(p.baseUrl).host,
            name: entry?.label ?? id,
            desc: toolCapable ? (entry?.desc ?? "支持工具和图片") : "仅文字对话",
            family,
            toolCapable,
            vision,
          };
        }),
    );
}
