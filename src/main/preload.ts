import { contextBridge, ipcRenderer, webFrame } from "electron";
import type { IpcRendererEvent } from "electron";
import type { ChatMessage, ToolSchema } from "../shared/types/ai";
import type { EncodingId } from "../shared/types/encoding";
import type {
  EventChannel,
  EventPayload,
  InvokeChannel,
  InvokeParams,
  InvokeResult,
  SendChannel,
  SendParams,
  SettingValue,
  CompletionRequest,
  CompletionStreamCallbacks,
  ChatStreamCallbacks,
  ChatStreamWithToolsCallbacks,
  TerminalDataEvent,
  TerminalExitEvent,
  DebugConfig,
  MenuEvent,
  LSPNotificationData,
  IndexProgress,
  IndexFileEvent,
  IndexCompleteStats,
  IndexSearchQuery,
  SearchInFilesParams,
} from "../shared/types/ipc";
import type { LogWriteEntry } from "../shared/types/log";

// ─── 类型化 IPC 助手 ─────────────────────────────────────
// ipcRenderer.invoke / send / on / removeListener 只允许出现在下面三个助手内（静态测试锁定）；
// 通道名、参数与返回值全部由 shared/types/ipc.ts 的契约推导，写错通道或形状在 tsc 阶段失败。

/** 类型化 ipcRenderer.invoke —— 通道名/参数/返回值由契约推导 */
function typedInvoke<K extends InvokeChannel>(
  channel: K,
  ...params: InvokeParams<K>
): Promise<InvokeResult<K>> {
  return ipcRenderer.invoke(channel, ...params);
}

/** 类型化 ipcRenderer.send（renderer → main 单向） */
function typedSend<K extends SendChannel>(channel: K, ...params: SendParams<K>): void {
  ipcRenderer.send(channel, ...params);
}

/** 类型化 ipcRenderer.on，返回取消订阅函数 */
function typedOn<K extends EventChannel>(
  channel: K,
  listener: (payload: EventPayload<K>) => void,
): () => void {
  const handler = (_event: IpcRendererEvent, payload: EventPayload<K>): void => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

// 窗口控制 API (TitleBar 使用)
const electronApi = {
  minimizeWindow: (): void => typedSend("window:minimize"),
  maximizeWindow: (): void => typedSend("window:maximize"),
  closeWindow: (): void => typedSend("window:close"),
  isMaximized: () => typedInvoke("window:isMaximized"),
  showAppMenu: (x: number, y: number): void => typedSend("window:showMenu", x, y),
  /** 页面的原生缩放比例（视图菜单的放大 / 缩小）。macOS 标题栏据此给红绿灯留位置 */
  getZoomFactor: (): number => webFrame.getZoomFactor(),
};
contextBridge.exposeInMainWorld("electronAPI", electronApi);

// 暴露安全的 API 给渲染进程
const mindcodeApi = {
  // 应用信息
  getVersion: () => typedInvoke("get-app-version"),

  // AI 服务
  agentApproval: (request: InvokeParams<"agent:approval">[0]) =>
    typedInvoke("agent:approval", request),
  onTestProgress: (callback: (event: EventPayload<"agent:testProgress">) => void) =>
    typedOn("agent:testProgress", callback),
  providers: {
    list: () => typedInvoke("providers:list"),
    save: (draft: InvokeParams<"providers:save">[0]) => typedInvoke("providers:save", draft),
    remove: (id: string) => typedInvoke("providers:remove", id),
    models: (draft: InvokeParams<"providers:models">[0]) => typedInvoke("providers:models", draft),
  },
  ai: {
    chat: (model: string, messages: ChatMessage[]) => typedInvoke("ai-chat", { model, messages }),
    getStats: () => typedInvoke("ai-stats"),
    cancelStream: (requestId: string) => typedSend("ai-stream-cancel", { requestId }),
    // 代码补全
    completion: (request: CompletionRequest) => typedInvoke("ai:completion", request),
    getCompletionSettings: () => typedInvoke("ai:completion-settings"),
    setCompletionSettings: (settings: { enabled?: boolean; model?: string; debounceMs?: number }) =>
      typedInvoke("ai:completion-settings-set", settings),
    // 流式代码补全
    completionStream: (
      request: CompletionRequest,
      callbacks: CompletionStreamCallbacks,
    ): (() => void) => {
      const requestId = `comp-stream-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const offToken = typedOn("ai:completion-stream-token", (data) => {
        if (data.requestId === requestId) callbacks.onToken(data.token);
      });
      const offDone = typedOn("ai:completion-stream-done", (data) => {
        if (data.requestId === requestId) {
          callbacks.onDone(data.fullText, data.cached);
          cleanup();
        }
      });
      const offError = typedOn("ai:completion-stream-error", (data) => {
        if (data.requestId === requestId) {
          callbacks.onError(data.error);
          cleanup();
        }
      });
      const cleanup = (): void => {
        offToken();
        offDone();
        offError();
      };
      typedSend("ai:completion-stream", { ...request, requestId });
      return cleanup;
    },
    chatStream: (
      model: string,
      messages: ChatMessage[],
      callbacks: ChatStreamCallbacks,
    ): (() => void) => {
      const requestId = `stream-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const offToken = typedOn("ai-stream-token", (data) => {
        if (data.requestId === requestId) callbacks.onToken(data.token);
      });
      const offComplete = typedOn("ai-stream-complete", (data) => {
        if (data.requestId === requestId) {
          callbacks.onComplete(data.fullText, { model: data.model || model });
          cleanup();
        }
      });
      const offError = typedOn("ai-stream-error", (data) => {
        if (data.requestId === requestId) {
          callbacks.onError(data.error, data.errorType);
          cleanup();
        }
      });
      const cleanup = (): void => {
        offToken();
        offComplete();
        offError();
        typedSend("ai-stream-cancel", { requestId });
      };
      typedSend("ai-chat-stream", { model, messages, requestId });
      return cleanup;
    },
    chatStreamWithTools: (
      model: string,
      messages: ChatMessage[],
      tools: ToolSchema[],
      callbacks: ChatStreamWithToolsCallbacks,
    ): (() => void) => {
      const requestId = `stream-tools-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const offToken = typedOn("ai-stream-token", (data) => {
        if (data.requestId === requestId) callbacks.onToken(data.token);
      });
      const offToolCall = typedOn("ai-stream-tool-call", (data) => {
        if (data.requestId === requestId) callbacks.onToolCall(data.toolCalls);
      });
      const offComplete = typedOn("ai-stream-complete", (data) => {
        if (data.requestId === requestId) {
          callbacks.onComplete(data.fullText, { model: data.model || model });
          cleanup();
        }
      });
      const offError = typedOn("ai-stream-error", (data) => {
        if (data.requestId === requestId) {
          callbacks.onError(data.error, data.errorType);
          cleanup();
        }
      });
      const cleanup = (): void => {
        offToken();
        offToolCall();
        offComplete();
        offError();
        typedSend("ai-stream-cancel", { requestId });
      };
      typedSend("ai-chat-stream-with-tools", { model, messages, tools, requestId });
      return cleanup;
    },
  },

  // 文件系统操作
  fs: {
    setWorkspace: (workspacePath: string) => typedInvoke("fs:setWorkspace", workspacePath),
    openFolder: () => typedInvoke("fs:openFolder"),
    readDir: (dirPath: string) => typedInvoke("fs:readDir", dirPath),
    readFile: (filePath: string, encoding?: EncodingId) =>
      typedInvoke("fs:readFile", filePath, encoding),
    readFileChunk: (filePath: string, startLine: number, endLine: number) =>
      typedInvoke("fs:readFileChunk", filePath, startLine, endLine),
    getLineCount: (filePath: string) => typedInvoke("fs:getLineCount", filePath),
    writeFile: (filePath: string, content: string, encoding?: EncodingId) =>
      typedInvoke("fs:writeFile", filePath, content, encoding),
    stat: (filePath: string) => typedInvoke("fs:stat", filePath),
    getEncodings: () => typedInvoke("fs:getEncodings"),
    detectEncoding: (filePath: string) => typedInvoke("fs:detectEncoding", filePath),
    getAllFiles: (workspacePath: string) => typedInvoke("fs:getAllFiles", workspacePath),
    searchInFiles: (params: SearchInFilesParams) => typedInvoke("fs:searchInFiles", params),
    createFolder: (folderPath: string) => typedInvoke("fs:createFolder", folderPath),
    createFile: (filePath: string, content?: string) =>
      typedInvoke("fs:createFile", filePath, content || ""),
    delete: (targetPath: string) => typedInvoke("fs:delete", targetPath),
    rename: (oldPath: string, newPath: string) => typedInvoke("fs:rename", oldPath, newPath),
    copy: (srcPath: string, destPath: string) => typedInvoke("fs:copy", srcPath, destPath),
    exists: (targetPath: string) => typedInvoke("fs:exists", targetPath),
  },

  // 设置
  settings: {
    get: (key: string) => typedInvoke("settings:get", key),
    set: (key: string, value: SettingValue) => typedInvoke("settings:set", key, value),
  },

  // 终端操作
  terminal: {
    execute: (command: string, cwd?: string) => typedInvoke("terminal:execute", command, cwd),
    cd: (currentDir: string, newDir: string) => typedInvoke("terminal:cd", currentDir, newDir),
    pwd: () => typedInvoke("terminal:pwd"),
    create: (options?: { cwd?: string }) => typedInvoke("terminal:create", options),
    write: (id: string, data: string) => typedInvoke("terminal:write", id, data),
    resize: (id: string, cols: number, rows: number) =>
      typedInvoke("terminal:resize", id, cols, rows),
    close: (id: string) => typedInvoke("terminal:close", id),
    onData: (callback: (data: TerminalDataEvent) => void): (() => void) =>
      typedOn("terminal:data", callback),
    onExit: (callback: (data: TerminalExitEvent) => void): (() => void) =>
      typedOn("terminal:exit", callback),
  },

  // Git 操作
  git: {
    isRepo: (workspacePath: string) => typedInvoke("git:isRepo", workspacePath),
    status: (workspacePath: string) => typedInvoke("git:status", workspacePath),
    currentBranch: (workspacePath: string) => typedInvoke("git:currentBranch", workspacePath),
    branches: (workspacePath: string) => typedInvoke("git:branches", workspacePath),
    stage: (workspacePath: string, filePaths: string[]) =>
      typedInvoke("git:stage", workspacePath, filePaths),
    unstage: (workspacePath: string, filePaths: string[]) =>
      typedInvoke("git:unstage", workspacePath, filePaths),
    commit: (workspacePath: string, message: string) =>
      typedInvoke("git:commit", workspacePath, message),
    diff: (workspacePath: string, filePath: string, staged?: boolean) =>
      typedInvoke("git:diff", workspacePath, filePath, staged || false),
    checkout: (workspacePath: string, branchName: string) =>
      typedInvoke("git:checkout", workspacePath, branchName),
    createBranch: (workspacePath: string, branchName: string) =>
      typedInvoke("git:createBranch", workspacePath, branchName),
    log: (workspacePath: string, limit?: number) =>
      typedInvoke("git:log", workspacePath, limit || 50),
    discard: (workspacePath: string, filePath: string) =>
      typedInvoke("git:discard", workspacePath, filePath),
  },

  // 菜单事件监听
  onMenuEvent: (callback: (event: MenuEvent, data?: string) => void): (() => void) => {
    const MENU_EVENTS = [
      "menu:newFile",
      "menu:openFile",
      "menu:openFolder",
      "menu:save",
      "menu:saveAs",
      "menu:closeEditor",
      "menu:find",
      "menu:findInFiles",
      "menu:replace",
      "menu:commandPalette",
      "menu:showExplorer",
      "menu:showSearch",
      "menu:showGit",
      "menu:toggleTerminal",
      "menu:toggleAI",
      "menu:goToFile",
      "menu:goToLine",
      "menu:newTerminal",
    ] as const satisfies readonly MenuEvent[];
    const offs = MENU_EVENTS.map((ev) =>
      typedOn(ev, (payload) => callback(ev, typeof payload === "string" ? payload : undefined)),
    );
    return () => offs.forEach((off) => off());
  },

  // 主题切换监听
  onThemeChange: (callback: (themeId: string) => void): (() => void) =>
    typedOn("theme:change", callback),

  // 文件系统变更监听
  onFileSystemChange: (
    callback: (data: { filePath: string; type: string }) => void,
  ): (() => void) => typedOn("fs:fileChanged", callback),

  // 对话框
  dialog: {
    showSaveDialog: (options: {
      defaultPath?: string;
      filters?: { name: string; extensions: string[] }[];
    }) => typedInvoke("dialog:showSaveDialog", options),
    showOpenDialog: (options: {
      filters?: { name: string; extensions: string[] }[];
      properties?: string[];
    }) => typedInvoke("dialog:showOpenDialog", options),
    showMessageBox: (options: {
      type?: string;
      title?: string;
      message: string;
      buttons?: string[];
    }) => typedInvoke("dialog:showMessageBox", options),
  },

  // LSP 语言服务器
  lsp: {
    start: (language: string, options?: { rootPath?: string }) =>
      typedInvoke("lsp:start", language, options),
    stop: (language: string) => typedInvoke("lsp:stop", language),
    request: (language: string, method: string, params: unknown) =>
      typedInvoke("lsp:request", language, method, params),
    notify: (language: string, method: string, params: unknown) =>
      typedInvoke("lsp:notify", language, method, params),
    status: (language: string) => typedInvoke("lsp:status", language),
    detect: (language: string) => typedInvoke("lsp:detect", language),
    onNotification: (callback: (data: LSPNotificationData) => void): (() => void) =>
      typedOn("lsp:notification", callback),
  },

  // 调试器
  debug: {
    start: (config: DebugConfig) => typedInvoke("debug:start", config),
    stop: (sessionId?: string) => typedInvoke("debug:stop", sessionId),
    continue: (sessionId?: string) => typedInvoke("debug:continue", sessionId),
    stepOver: (sessionId?: string) => typedInvoke("debug:stepOver", sessionId),
    stepInto: (sessionId?: string) => typedInvoke("debug:stepInto", sessionId),
    stepOut: (sessionId?: string) => typedInvoke("debug:stepOut", sessionId),
    pause: (sessionId?: string) => typedInvoke("debug:pause", sessionId),
    restart: (sessionId?: string) => typedInvoke("debug:restart", sessionId),
    addBreakpoint: (file: string, line: number, options?: { condition?: string }) =>
      typedInvoke("debug:addBreakpoint", file, line, options),
    removeBreakpoint: (breakpointId: string) => typedInvoke("debug:removeBreakpoint", breakpointId),
    toggleBreakpoint: (file: string, line: number) =>
      typedInvoke("debug:toggleBreakpoint", file, line),
    getBreakpoints: (file?: string) => typedInvoke("debug:getBreakpoints", file),
    getVariables: (sessionId?: string, frameId?: number) =>
      typedInvoke("debug:getVariables", sessionId, frameId),
    evaluate: (expression: string, frameId?: number) =>
      typedInvoke("debug:evaluate", expression, frameId),
    getSession: (sessionId?: string) => typedInvoke("debug:getSession", sessionId),
    listSessions: () => typedInvoke("debug:listSessions"),
  },

  // 代码索引服务
  index: {
    indexWorkspace: (workspacePath: string) => typedInvoke("index:indexWorkspace", workspacePath),
    getProgress: () => typedInvoke("index:getProgress"),
    getStats: () => typedInvoke("index:getStats"),
    search: (query: IndexSearchQuery) => typedInvoke("index:search", query),
    searchSymbols: (name: string, limit?: number) =>
      typedInvoke("index:searchSymbols", name, limit),
    getFileSymbols: (filePath: string) => typedInvoke("index:getFileSymbols", filePath),
    findDefinition: (symbolName: string) => typedInvoke("index:findDefinition", symbolName),
    findReferences: (symbolId: string) => typedInvoke("index:findReferences", symbolId),
    getRelatedCode: (query: string, limit?: number) =>
      typedInvoke("index:getRelatedCode", query, limit),
    cancel: () => typedInvoke("index:cancel"),
    clear: () => typedInvoke("index:clear"),
    onProgress: (callback: (progress: IndexProgress) => void): (() => void) =>
      typedOn("index:progress", callback),
    onFileIndexed: (callback: (data: IndexFileEvent) => void): (() => void) =>
      typedOn("index:fileIndexed", callback),
    onComplete: (callback: (stats: IndexCompleteStats) => void): (() => void) =>
      typedOn("index:complete", callback),
  },

  // 性能 Dashboard
  dashboard: {
    getStats: () => typedInvoke("dashboard:stats"),
  },

  // 日志服务
  log: {
    write: (entry: LogWriteEntry): void => typedSend("log:write", entry),
    getPath: () => typedInvoke("log:getPath"),
    export: () => typedInvoke("log:export"),
  },

  // 插件管理
  plugins: {
    list: () => typedInvoke("plugins:list"),
    verify: (pluginId: string) => typedInvoke("plugins:verify", pluginId),
    uninstall: (pluginId: string) => typedInvoke("plugins:uninstall", pluginId),
    getDir: () => typedInvoke("plugins:getDir"),
  },

  // Open VSX 市场（主进程代理，渲染进程不得直连）
  marketplace: {
    search: (params: { query: string; category?: string; size?: number }) =>
      typedInvoke("marketplace:search", params),
    getExtension: (namespace: string, name: string) =>
      typedInvoke("marketplace:getExtension", { namespace, name }),
  },
};
contextBridge.exposeInMainWorld("mindcode", mindcodeApi);

// ─── 全局类型声明：直接从实现派生，杜绝手写副本漂移 ───
export type ElectronApi = typeof electronApi;
export type MindcodeApi = typeof mindcodeApi;

declare global {
  interface Window {
    electronAPI: ElectronApi;
    mindcode: MindcodeApi;
  }
}
