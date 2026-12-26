/**
 * Code Indexing IPC Handlers
 *
 * 处理代码索引的创建、搜索、符号查找等操作。
 */
import path from "path";
import { type IndexService, createIndexService } from "../../core/indexing";
import type { IPCContext } from "./types";
import { sendToRenderer, typedHandle } from "./_typed";

let indexService: IndexService | null = null;

let initializing: Promise<IndexService> | null = null;
function getOrCreateIndexService(): Promise<IndexService> {
  if (indexService) return Promise.resolve(indexService);
  if (!initializing) {
    const service = createIndexService();
    initializing = service
      .initialize()
      .then(() => {
        indexService = service;
        return service;
      })
      .finally(() => {
        initializing = null;
      });
  }
  return initializing;
}

export function resetWorkspaceIndex(): void {
  indexService?.cancelIndexing();
  indexService?.clearIndex();
}

export function registerIndexHandlers(ctx: IPCContext): void {
  const mainWindow = ctx.getMainWindow;

  typedHandle("index:indexWorkspace", async (_event, workspacePath) => {
    try {
      const service = await getOrCreateIndexService();

      if (path.resolve(workspacePath) !== ctx.getWorkspacePath()) {
        return { success: false, error: "只能索引当前工作区" };
      }
      service.on("onProgress", (progress) => {
        sendToRenderer(mainWindow()?.webContents, "index:progress", progress);
      });
      service.on("onFileIndexed", (filePath, symbolCount) => {
        sendToRenderer(mainWindow()?.webContents, "index:fileIndexed", { filePath, symbolCount });
      });
      service.on("onComplete", (stats) => {
        sendToRenderer(mainWindow()?.webContents, "index:complete", stats);
      });

      void service.indexDirectory(workspacePath).catch((err: Error) => {
        sendToRenderer(mainWindow()?.webContents, "index:progress", {
          ...service.getProgress(),
          status: "error",
          errors: [{ file: workspacePath, error: err.message }],
        });
      });

      return { success: true, message: "Indexing started" };
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message };
    }
  });

  typedHandle("index:getProgress", async () => {
    if (!indexService) return { status: "idle", totalFiles: 0, indexedFiles: 0 };
    return indexService.getProgress();
  });

  typedHandle("index:getStats", async () => {
    if (!indexService)
      return {
        totalFiles: 0,
        totalSymbols: 0,
        totalCallRelations: 0,
        totalDependencies: 0,
        totalChunks: 0,
      };
    return indexService.getStats();
  });

  typedHandle("index:search", async (_event, query) => {
    try {
      const service = await getOrCreateIndexService();
      const results = await service.searchCode({
        query: query.query,
        type: query.type || "hybrid",
        limit: query.limit || 20,
        fileFilter: query.fileFilter,
        kindFilter: query.kindFilter,
      });
      return { success: true, data: results };
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message };
    }
  });

  typedHandle("index:searchSymbols", async (_event, name, limit) => {
    try {
      const service = await getOrCreateIndexService();
      const symbols = await service.searchSymbols(name, limit || 20);
      return { success: true, data: symbols };
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message };
    }
  });

  typedHandle("index:getFileSymbols", async (_event, filePath) => {
    try {
      const service = await getOrCreateIndexService();
      const symbols = await service.getFileSymbols(filePath);
      return { success: true, data: symbols };
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message };
    }
  });

  typedHandle("index:findDefinition", async (_event, symbolName) => {
    try {
      const service = await getOrCreateIndexService();
      const definition = await service.findDefinition(symbolName);
      return { success: true, data: definition };
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message };
    }
  });

  typedHandle("index:findReferences", async (_event, symbolId) => {
    try {
      const service = await getOrCreateIndexService();
      const references = await service.findReferences(symbolId);
      return { success: true, data: references };
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message };
    }
  });

  typedHandle("index:getRelatedCode", async (_event, query, limit) => {
    try {
      const service = await getOrCreateIndexService();
      const related = await service.getRelatedCode(query, limit || 10);
      return { success: true, data: related };
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message };
    }
  });

  typedHandle("index:cancel", async () => {
    if (indexService) {
      indexService.cancelIndexing();
      return { success: true };
    }
    return { success: false, error: "No indexing in progress" };
  });

  typedHandle("index:clear", async () => {
    if (indexService) {
      resetWorkspaceIndex();
      return { success: true };
    }
    return { success: false, error: "Index service not initialized" };
  });
}
