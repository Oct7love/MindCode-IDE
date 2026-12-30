import { app, safeStorage } from "electron";
import { join } from "path";
import { defaultAIConfig } from "../../core/ai/config";
import { ProviderStore, ConfigError } from "../providers/provider-store";
import { listModels } from "../providers/model-listing";
import type { IPCResult } from "../../shared/types/ipc";
import { validateSender, type IPCContext } from "./types";
import { typedHandle } from "./_typed";

let store: ProviderStore | undefined;
export function providers(): ProviderStore {
  return (store ??= new ProviderStore(
    join(app.getPath("userData"), "providers"),
    safeStorage,
    defaultAIConfig,
  ));
}
async function guarded<T>(run: () => T | Promise<T>): Promise<IPCResult<T>> {
  try {
    return { success: true, data: await run() };
  } catch (e) {
    return {
      success: false,
      error:
        e instanceof ConfigError ? e.message : "无法读取或保存供应商，请检查系统钥匙串和数据目录",
    };
  }
}
export function registerProviders(ctx: IPCContext, changed: () => void): void {
  typedHandle("providers:list", (event) => {
    if (!validateSender(event, ctx)) return { success: false };
    return guarded(() => ({ rows: providers().list(), notice: providers().notice }));
  });
  typedHandle("providers:save", (event, draft) => {
    if (!validateSender(event, ctx)) return { success: false };
    return guarded(() => {
      providers().save(draft);
      changed();
      return providers().list();
    });
  });
  typedHandle("providers:remove", (event, id) => {
    if (!validateSender(event, ctx)) return { success: false };
    return guarded(() => {
      providers().remove(id);
      changed();
      return providers().list();
    });
  });
  typedHandle("providers:models", (event, draft) => {
    if (!validateSender(event, ctx)) return { success: false };
    return guarded(() => listModels(providers().target(draft)));
  });
}
