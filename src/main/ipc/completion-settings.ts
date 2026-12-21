/**
 * 补全设置的读取规则（从设置存储得到契约里的 CompletionSettings）。
 * 行内补全不开放时 enabled 恒为 false；保存的模型若已不在模型目录里，换成快模型。
 */
import type { CompletionSettings } from "../../shared/types/ipc";
import {
  DEFAULT_FAST_MODEL,
  getModel,
  isInlineCompletionAvailable,
} from "../../shared/models/catalog";

export function resolveCompletionSettings(stored: Record<string, unknown>): CompletionSettings {
  const savedModel = stored["completion.model"];
  const savedDebounce = stored["completion.debounceMs"];
  return {
    enabled: isInlineCompletionAvailable() && stored["completion.enabled"] === true,
    model: typeof savedModel === "string" && getModel(savedModel) ? savedModel : DEFAULT_FAST_MODEL,
    debounceMs: typeof savedDebounce === "number" ? savedDebounce : 150,
  };
}
