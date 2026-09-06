/**
 * Settings & Dialog IPC Handlers
 *
 * 处理应用设置的读写、对话框显示、主题切换、补全设置等。
 */
import { dialog, app } from "electron";
import * as path from "path";
import * as fs from "fs";
import type { IPCContext } from "./types";
import type { SettingValue } from "../../shared/types/ipc";
import { typedHandle, typedOn, sendToRenderer } from "./_typed";
import { logger } from "../../core/logger";

const log = logger.child("Settings");

const settingsPath = path.join(app.getPath("userData"), "settings.json");

function loadSettings(): Record<string, unknown> {
  try {
    if (fs.existsSync(settingsPath)) {
      const data = fs.readFileSync(settingsPath, "utf-8");
      return JSON.parse(data);
    }
  } catch (error) {
    log.error("加载设置失败", error);
  }
  return {};
}

function saveSettings(settings: Record<string, unknown>): void {
  try {
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), "utf-8");
  } catch (error) {
    log.error("保存设置失败", error);
  }
}

const settingsCache = loadSettings();

/** 获取设置缓存（供其他模块使用） */
export function getSettingsCache(): Record<string, unknown> {
  return settingsCache;
}

export function registerSettingsHandlers(ctx: IPCContext): void {
  const mainWindow = ctx.getMainWindow;

  typedHandle("get-app-version", () => app.getVersion());

  // 设置读写
  typedHandle("settings:get", (_event, key) => {
    // 存储层无类型，契约层收窄为 SettingValue
    return settingsCache[key] as SettingValue | undefined;
  });

  typedHandle("settings:set", (_event, key, value) => {
    settingsCache[key] = value;
    saveSettings(settingsCache);
  });

  // 对话框
  typedHandle("dialog:showSaveDialog", async (_event, options) => {
    const win = mainWindow();
    if (!win) return { canceled: true, filePath: undefined };
    const result = await dialog.showSaveDialog(win, {
      defaultPath: options.defaultPath,
      filters: options.filters || [{ name: "All Files", extensions: ["*"] }],
    });
    return { canceled: result.canceled, filePath: result.filePath };
  });

  typedHandle("dialog:showOpenDialog", async (_event, options) => {
    const win = mainWindow();
    if (!win) return { canceled: true, filePaths: [] };
    const result = await dialog.showOpenDialog(win, {
      filters: options.filters || [{ name: "All Files", extensions: ["*"] }],
      properties: (options.properties as ("openFile" | "openDirectory")[]) || ["openFile"],
    });
    return { canceled: result.canceled, filePaths: result.filePaths };
  });

  typedHandle("dialog:showMessageBox", async (_event, options) => {
    const win = mainWindow();
    if (!win) return { response: 0 };
    const result = await dialog.showMessageBox(win, {
      type: (options.type as "info" | "warning" | "error" | "question") || "info",
      title: options.title || "MindCode",
      message: options.message,
      buttons: options.buttons || ["OK"],
    });
    return { response: result.response };
  });

  // 主题切换
  typedOn("theme:change", (_event, themeId) => {
    sendToRenderer(mainWindow()?.webContents, "theme:change", themeId);
  });

  // 补全设置
  typedHandle("ai:completion-settings", async () => {
    // 存储层无类型，契约层收窄为 CompletionSettings（与 settings:get 同源问题）
    const enabled = (settingsCache["completion.enabled"] as boolean | undefined) ?? true;
    const model =
      (settingsCache["completion.model"] as string | undefined) ?? "claude-haiku-4-5-20251001";
    const debounceMs = (settingsCache["completion.debounceMs"] as number | undefined) ?? 150;
    return { enabled, model, debounceMs };
  });

  typedHandle("ai:completion-settings-set", async (_event, settings) => {
    if (settings.enabled !== undefined) settingsCache["completion.enabled"] = settings.enabled;
    if (settings.model !== undefined) settingsCache["completion.model"] = settings.model;
    if (settings.debounceMs !== undefined)
      settingsCache["completion.debounceMs"] = settings.debounceMs;
    saveSettings(settingsCache);
    return { success: true };
  });
}
