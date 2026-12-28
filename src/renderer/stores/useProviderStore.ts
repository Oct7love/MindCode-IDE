import { create } from "zustand";
import { DEFAULT_CHAT_MODEL, DEFAULT_GPT_MODEL } from "@shared/models/catalog";
import {
  providerOptions,
  type ProviderView,
  type ModelOption,
  type ProviderDraft,
} from "@shared/models/providers";
import { useAIStore, type AIMode } from "./useAIStore";

const STORAGE = "mindcode.modelByMode";
type Selection = Record<AIMode, string>;
export function reconcile(options: ModelOption[], prior: Partial<Selection>): Selection {
  function select(mode: AIMode): string {
    const before = prior[mode];
    const allowed = options.filter((m) => mode !== "agent" || m.toolCapable);
    // 保留失效的键作为重选标记。删除或停用后，即使重启也不能自动换一家。
    if (typeof before === "string" && before.includes("::")) return before;
    if (new Set(allowed.map((m) => m.providerId)).size > 1) return "";
    return (
      (
        allowed.find((m) => m.model === DEFAULT_CHAT_MODEL) ??
        allowed.find((m) => m.model === DEFAULT_GPT_MODEL) ??
        allowed[0]
      )?.id ?? ""
    );
  }
  return {
    chat: select("chat"),
    plan: select("plan"),
    debug: select("debug"),
    agent: select("agent"),
  };
}
export function remember(selection: Selection): void {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(selection));
  } catch {
    /* 存储不可用时只保留本次选择 */
  }
}
function readChoice(): Partial<Selection> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

interface ProviderState {
  rows: ProviderView[];
  options: ModelOption[];
  loaded: boolean;
  error: string;
  notice: string;
  refresh(): Promise<void>;
  save(draft: ProviderDraft): Promise<string>;
  remove(id: string): Promise<string>;
}
export const useProviderStore = create<ProviderState>((set, get) => {
  function apply(rows: ProviderView[], notice = ""): void {
    const options = providerOptions(rows);
    const current = useAIStore.getState();
    const modelByMode = reconcile(options, get().loaded ? current.modelByMode : readChoice());
    useAIStore.setState({ modelByMode, model: modelByMode[current.mode] });
    remember(modelByMode);
    set({ rows, options, loaded: true, error: "", notice });
  }
  return {
    rows: [],
    options: [],
    loaded: false,
    error: "",
    notice: "",
    async refresh() {
      try {
        const result = await window.mindcode.providers.list();
        if (result.data) apply(result.data.rows, result.data.notice);
        else set({ error: result.error || "读取供应商失败" });
      } catch {
        set({ error: "无法连接供应商设置" });
      }
    },
    async save(draft) {
      try {
        const result = await window.mindcode.providers.save(draft);
        if (result.data) {
          apply(result.data);
          return "";
        }
        return result.error || "保存失败";
      } catch {
        return "保存失败";
      }
    },
    async remove(id) {
      try {
        const result = await window.mindcode.providers.remove(id);
        if (result.data) {
          apply(result.data);
          return "";
        }
        return result.error || "删除失败";
      } catch {
        return "删除失败";
      }
    },
  };
});
useAIStore.subscribe((next, prev) => {
  if (next.modelByMode !== prev.modelByMode && useProviderStore.getState().loaded)
    remember(next.modelByMode);
});
export function optionFor(id: string): ModelOption | undefined {
  return useProviderStore.getState().options.find((m) => m.id === id);
}
export function useAskTarget(): ModelOption | undefined {
  const id = useAIStore((s) => s.modelByMode.chat);
  return useProviderStore((s) => s.options.find((m) => m.id === id));
}
export const MANAGE_PROVIDERS = "mindcode:manage-providers";
export function manageProviders(id?: string): void {
  window.dispatchEvent(new CustomEvent(MANAGE_PROVIDERS, { detail: id }));
}
