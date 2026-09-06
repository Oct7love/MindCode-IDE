/**
 * LSP IPC Handlers
 *
 * 处理语言服务器的启动/停止、请求/通知转发。
 */
import { getLSPManager } from "../lsp-manager";
import type { IPCContext } from "./types";
import { typedHandle, sendToRenderer } from "./_typed";

export function registerLSPHandlers(ctx: IPCContext): void {
  const lspManager = getLSPManager();
  const mainWindow = ctx.getMainWindow;

  typedHandle("lsp:start", async (_event, language, options) => {
    return lspManager.start(language, options);
  });

  typedHandle("lsp:stop", async (_event, language) => {
    await lspManager.stop(language);
    return { success: true };
  });

  typedHandle("lsp:request", async (_event, language, method, params) => {
    try {
      const result = await lspManager.request(language, method, params);
      return { success: true, data: result };
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message };
    }
  });

  typedHandle("lsp:notify", async (_event, language, method, params) => {
    await lspManager.notify(language, method, params);
    return { success: true };
  });

  typedHandle("lsp:status", async (_event, language) => {
    return lspManager.getStatus(language);
  });

  typedHandle("lsp:detect", async (_event, language) => {
    return lspManager.detect(language);
  });

  // 转发 LSP 通知到渲染进程
  lspManager.on("notification", (language: string, method: string, params: unknown) => {
    sendToRenderer(mainWindow()?.webContents, "lsp:notification", { language, method, params });
  });
}
