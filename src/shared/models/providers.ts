import { getModel, MODEL_CATALOG, type ModelFamily } from "./catalog";

export const TYPES = {
  anthropic: "Anthropic 官方",
  openai: "OpenAI 官方",
  relay: "中转站",
} as const;
export const OFFICIAL = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com/v1",
};
export type Format = keyof typeof OFFICIAL;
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

export function initialProvider(kind: ProviderConfig["kind"]): ProviderConfig {
  const format = kind === "relay" ? "anthropic" : kind;
  return {
    kind,
    format,
    name: TYPES[kind],
    baseUrl: kind === "relay" ? "" : OFFICIAL[kind],
    enabled: true,
    models:
      kind === "relay"
        ? []
        : MODEL_CATALOG.filter((m) => m.family === (kind === "openai" ? "gpt" : "claude")).map(
            ({ id }) => ({ id, enabled: true }),
          ),
  };
}

export function familyFor(id: string): ModelFamily | undefined {
  return /^(claude|gpt)-[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,159}$/.exec(id)?.[1] as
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
          return {
            id: [p.id, p.revision, id].join("::"),
            model: id,
            provider: p.name,
            providerId: p.id,
            host: new URL(p.baseUrl).host,
            name: entry?.label ?? id,
            desc: nativeClaude ? (entry?.desc ?? "支持工具和图片") : "仅文字对话",
            family,
            toolCapable: nativeClaude,
            vision: nativeClaude,
          };
        }),
    );
}
