import type { ApprovalRequest, ApprovalResponse } from "../agentPermissions";
/**
 * IPC 类型契约 —— main/renderer 的类型安全桥梁
 *
 * 所有 IPC channel 的请求参数和返回值类型在此集中定义，
 * 确保 preload.ts 和 handler 两端的类型一致性。
 */
import type { ModelFamily } from "../models/catalog";
import type { ProviderView, ProviderDraft } from "../models/providers";
import type { ChatMessage, ToolCallInfo, ToolSchema } from "./ai";
import type { LogLevel, LogEntry, LogWriteEntry } from "./log";
import type { EncodingId } from "./encoding";

// ─── 通用类型 ──────────────────────────────────────────

export interface IPCResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  errorCode?: string;
}

/** 设置值的合法类型 */
export type SettingValue = string | number | boolean | null | Record<string, unknown>;

// ─── AI 模块类型 ────────────────────────────────────────

export interface AIChatResult extends IPCResult<string> {
  errorType?: string;
  model?: string;
}

export interface AIStatsResult {
  queue: Record<string, { running: number; queued: number }>;
  breakers: Record<string, { open: boolean; failCount: number }>;
  /** 各模型系列是否配了 Key（只有布尔值） */
  configured: Record<ModelFamily, boolean>;
}

export interface CompletionRequest {
  filePath: string;
  code: string;
  cursorLine: number;
  cursorColumn: number;
  model?: string;
}

export interface CompletionResult extends IPCResult<string> {
  cached?: boolean;
  model?: string;
}

export interface CompletionSettings {
  enabled: boolean;
  model: string;
  debounceMs: number;
}

/** 流式聊天回调（渲染进程侧） */
export interface ChatStreamCallbacks {
  onToken: (token: string) => void;
  onComplete: (fullText: string, meta?: { model: string }) => void;
  onError: (error: string, errorType?: string) => void;
}

/** 流式聊天 + 工具调用回调 */
export interface ChatStreamWithToolsCallbacks extends ChatStreamCallbacks {
  onToolCall: (calls: ToolCallInfo[]) => void;
}

/** 流式补全回调 */
export interface CompletionStreamCallbacks {
  onToken: (token: string) => void;
  onDone: (fullText: string, cached: boolean) => void;
  onError: (error: string) => void;
}

// ─── 流式 IPC 事件数据 ──────────────────────────────────

export interface StreamTokenData {
  requestId: string;
  token: string;
}

export interface StreamCompleteData {
  requestId: string;
  fullText: string;
  model?: string;
}

export interface StreamErrorData {
  requestId: string;
  error: string;
  errorType?: string;
}

export interface StreamToolCallData {
  requestId: string;
  toolCalls: ToolCallInfo[];
}

export interface CompletionStreamTokenData {
  requestId: string;
  token: string;
}

export interface CompletionStreamDoneData {
  requestId: string;
  fullText: string;
  cached: boolean;
}

export interface CompletionStreamErrorData {
  requestId: string;
  error: string;
}

// ─── 文件系统模块类型 ───────────────────────────────────

/** 目录项（fs:readDir）。契约以实现为准：主进程只返回这三个字段。 */
export interface FileEntry {
  name: string;
  path: string;
  type: "file" | "folder";
}

/** 文件元信息（fs:stat）。契约以实现为准：mtime 为 fs.Stats.mtime.toISOString()。 */
export interface FileStat {
  isFile: boolean;
  isDirectory: boolean;
  size: number;
  mtime: string;
}

export interface FileChunkData {
  lines: string[];
  startLine: number;
  endLine: number;
  totalRead: number;
}

export interface FileListEntry {
  name: string;
  path: string;
  relativePath: string;
}

export interface SearchMatch {
  file: string;
  relativePath: string;
  line: number;
  column: number;
  text: string;
  matchStart: number;
  matchEnd: number;
}

export interface SearchInFilesParams {
  workspacePath: string;
  query: string;
  maxResults?: number;
}

export interface EncodingInfo {
  id: string;
  label: string;
}

// ─── 终端模块类型 ───────────────────────────────────────

export interface TerminalCreateOptions {
  cwd?: string;
}

export interface TerminalExecResult {
  stdout: string;
  stderr: string;
}

export interface TerminalDataEvent {
  id: string;
  data: string;
}

export interface TerminalExitEvent {
  id: string;
  exitCode: number;
}

// ─── Git 模块类型 ───────────────────────────────────────

export interface GitFileStatus {
  path: string;
  status: string;
  staged: boolean;
  /** 同一文件同时存在暂存和未暂存的修改。 */
  unstagedStatus?: string;
  /** 重命名前的路径（只有重命名才有） */
  originalPath?: string;
}

export interface GitBranch {
  name: string;
  current: boolean;
}

export interface GitCommitLog {
  hash: string;
  shortHash: string;
  author: string;
  email: string;
  date: string;
  message: string;
}

// ─── Dialog 模块类型 ────────────────────────────────────

export interface DialogFilter {
  name: string;
  extensions: string[];
}

export interface SaveDialogOptions {
  defaultPath?: string;
  filters?: DialogFilter[];
}

export interface OpenDialogOptions {
  filters?: DialogFilter[];
  properties?: string[];
}

export interface MessageBoxOptions {
  type?: string;
  title?: string;
  message: string;
  buttons?: string[];
}

// ─── LSP 模块类型 ───────────────────────────────────────

export interface LSPStartOptions {
  rootPath?: string;
}

export interface LSPStatus {
  state: string;
  capabilities?: Record<string, unknown>;
}

export interface LSPDetectResult {
  available: boolean;
  command: string;
  installHint?: string;
}

export interface LSPNotificationData {
  language: string;
  method: string;
  params: unknown;
}

// ─── Debug 模块类型 ─────────────────────────────────────

export interface DebugConfig {
  type: string;
  name: string;
  program?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  runtimeExecutable?: string;
  runtimeArgs?: string[];
  port?: number;
  host?: string;
  sourceMaps?: boolean;
  outFiles?: string[];
  stopOnEntry?: boolean;
  console?: "internalConsole" | "integratedTerminal" | "externalTerminal";
}

/** DAP 断点（setBreakpoints 响应） */
export interface DebugBreakpoint {
  id?: number;
  verified: boolean;
  line?: number;
  column?: number;
  message?: string;
  source?: { name?: string; path?: string };
}

/** DAP 栈帧 */
export interface DebugStackFrame {
  id: number;
  name: string;
  source?: { name?: string; path?: string; sourceReference?: number };
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
}

/** DAP 变量 */
export interface DebugVariable {
  name: string;
  value: string;
  type?: string;
  variablesReference: number;
}

/** 调试会话信息（与 main/debugger/session-manager 的运行时形状一致） */
export interface DebugSessionInfo {
  id: string;
  language: string;
  state: "initializing" | "running" | "paused" | "stopped";
  config: Record<string, unknown>;
  threadId: number;
}

export interface DebugStartResult {
  success: boolean;
  sessionId?: string;
  error?: string;
  errorCode?: string;
}

/** main → renderer 的 debug:event 载荷 */
export interface DebugEventPayload {
  event: "sessionStopped" | "stopped" | "continued" | "exited" | "output";
  sessionId: string;
  reason?: string;
  threadId?: number;
  text?: string;
  exitCode?: number;
  category?: string;
  output?: string;
}

// ─── Index 模块类型 ─────────────────────────────────────

/** 符号类型，成员与 core/indexing/types.ts 的 SymbolKind 完全一致 */
export type IndexSymbolKind =
  | "function"
  | "class"
  | "interface"
  | "type"
  | "variable"
  | "constant"
  | "enum"
  | "method"
  | "property"
  | "parameter"
  | "import"
  | "export"
  | "namespace"
  | "module";

export interface IndexSearchQuery {
  query: string;
  /** 与 core/indexing 的 SearchType 一致（handler 透传给 searchCode，缺省 "hybrid"） */
  type?: "symbol" | "semantic" | "hybrid";
  limit?: number;
  fileFilter?: string[];
  kindFilter?: IndexSymbolKind[];
}

export interface IndexSearchResultItem {
  item: IndexSymbol | IndexChunk;
  score: number;
  matchType: "exact" | "fuzzy" | "semantic";
  highlights?: string[];
  context?: string;
}

export interface IndexSearchResult {
  items: IndexSearchResultItem[];
  totalCount: number;
  timeTaken: number;
  hasMore: boolean;
}

export interface IndexSymbol {
  id: string;
  name: string;
  kind: IndexSymbolKind;
  filePath: string;
  startLine: number;
  endLine: number;
  containerName?: string;
  signature?: string;
}

/** 代码块（语义检索命中时 IndexSearchResultItem.item 的另一种形态） */
export interface IndexChunk {
  id: string;
  symbolId?: string;
  filePath: string;
  startLine: number;
  endLine: number;
  text: string;
  embedding?: number[];
  embeddingModel?: string;
}

/** index:findReferences 的一条调用点（handler 返回调用者而非符号本身） */
export interface IndexReference {
  caller: IndexSymbol | null;
  line: number;
  expression: string;
}

/** 索引进度，字段与 core/indexing/types.ts 的 IndexProgress 一一对应 */
export interface IndexProgress {
  totalFiles: number;
  indexedFiles: number;
  currentFile?: string;
  status: "idle" | "scanning" | "indexing" | "complete" | "error";
  startTime?: number;
  /** 预计剩余时间（秒） */
  estimatedRemaining?: number;
  errors?: Array<{ file: string; error: string }>;
}

export interface IndexStats {
  totalFiles: number;
  totalSymbols: number;
  totalCallRelations: number;
  totalDependencies: number;
  totalChunks: number;
}

export interface IndexFileEvent {
  filePath: string;
  symbolCount: number;
}

export interface IndexCompleteStats {
  files: number;
  symbols: number;
  time: number;
}

export interface RelatedCodeEntry {
  filePath: string;
  code: string;
  relevance: number;
}

// ─── Dashboard 模块类型 ─────────────────────────────────

export interface DashboardStats {
  system: {
    memoryRss: number;
    heapUsed: number;
    heapTotal: number;
    external: number;
    osTotalMem: number;
    osFreeMem: number;
    uptime: number;
    cpuUser: number;
    cpuSystem: number;
    platform: string;
    nodeVersion: string;
  };
  ai: {
    totalRequests: number;
    completedRequests: number;
    failedRequests: number;
    avgLatency: number;
    queueLength: number;
    p50Latency: number;
    p95Latency: number;
    p99Latency: number;
    latencyHistory: number[];
  };
  startup: { marks: Record<string, number>; measures: Record<string, number>; totalMs: number };
  cache: { size: number; hotPatterns: number };
}

// ─── Plugins 模块类型 ───────────────────────────────────

/** plugins:list 条目：manifest 原样 + 主进程附加字段 */
export interface InstalledPluginInfo {
  id: string;
  name: string;
  version: string;
  main?: string;
  permissions?: string[];
  _checksum: string;
  _dir: string;
  [key: string]: unknown;
}

export interface PluginVerifyInfo {
  manifest: Record<string, unknown>;
  manifestChecksum: string;
  mainChecksum: string;
  warnings: string[];
  verified: boolean;
}

// ─── Marketplace 模块类型（Open VSX，主进程代理） ───────

export interface SanitizedExtension {
  id: string;
  name: string;
  namespace: string;
  displayName: string;
  description: string;
  version: string;
  author: string;
  category: "theme" | "language" | "snippet" | "tool" | "ai" | "other";
  tags: string[];
  downloads: number;
  rating: number;
  repository?: string;
}

export interface SearchParams {
  query: string;
  category?: string;
  size?: number;
}

// ─── 菜单事件类型 ───────────────────────────────────────

export type MenuEvent =
  | "menu:newFile"
  | "menu:openFile"
  | "menu:openFolder"
  | "menu:save"
  | "menu:saveAs"
  | "menu:closeEditor"
  | "menu:find"
  | "menu:findInFiles"
  | "menu:replace"
  | "menu:commandPalette"
  | "menu:showExplorer"
  | "menu:showSearch"
  | "menu:showGit"
  | "menu:toggleTerminal"
  | "menu:toggleAI"
  | "menu:goToFile"
  | "menu:goToLine"
  | "menu:newTerminal";

// ─── IPC Channel 契约（单一源） ──────────────────────────
// 规则：
// 1. 三张常量表是运行时可枚举的通道名单，三张 Map 是类型契约；文件底部的编译期断言保证二者 key 集合完全一致。
// 2. 新增/删除通道必须同时改常量表与 Map，否则 tsc 失败；main 侧注册与 preload 调用都从这里推导类型。
// 3. 参数/返回以 main 侧 handler 的真实实现为准。

/** renderer → main，请求/响应（ipcMain.handle） */
export const INVOKE_CHANNELS = [
  // 应用 / 窗口 / 日志
  "get-app-version",
  "window:isMaximized",
  "log:getPath",
  "log:getBuffer",
  "log:export",
  // AI
  "agent:approval",
  "providers:list",
  "providers:save",
  "providers:remove",
  "providers:models",
  "ai-chat",
  "ai-stats",
  "ai:completion",
  "ai:completion-settings",
  "ai:completion-settings-set",
  // 文件系统
  "fs:setWorkspace",
  "fs:openFolder",
  "fs:readDir",
  "fs:readFile",
  "fs:readFileChunk",
  "fs:getLineCount",
  "fs:writeFile",
  "fs:stat",
  "fs:getEncodings",
  "fs:detectEncoding",
  "fs:getAllFiles",
  "fs:searchInFiles",
  "fs:createFolder",
  "fs:createFile",
  "fs:delete",
  "fs:rename",
  "fs:copy",
  "fs:exists",
  // 设置 / 对话框
  "settings:get",
  "settings:set",
  "dialog:showSaveDialog",
  "dialog:showOpenDialog",
  "dialog:showMessageBox",
  // 终端
  "terminal:execute",
  "terminal:cd",
  "terminal:pwd",
  "terminal:create",
  "terminal:write",
  "terminal:resize",
  "terminal:close",
  // Git
  "git:isRepo",
  "git:status",
  "git:currentBranch",
  "git:branches",
  "git:stage",
  "git:unstage",
  "git:commit",
  "git:diff",
  "git:checkout",
  "git:createBranch",
  "git:log",
  "git:discard",
  // LSP
  "lsp:start",
  "lsp:stop",
  "lsp:request",
  "lsp:notify",
  "lsp:status",
  "lsp:detect",
  // Debug
  "debug:start",
  "debug:stop",
  "debug:continue",
  "debug:stepOver",
  "debug:stepInto",
  "debug:stepOut",
  "debug:pause",
  "debug:restart",
  "debug:setBreakpoints",
  "debug:addBreakpoint",
  "debug:removeBreakpoint",
  "debug:toggleBreakpoint",
  "debug:getBreakpoints",
  "debug:getVariables",
  "debug:evaluate",
  "debug:stackTrace",
  "debug:getSession",
  "debug:listSessions",
  "debug:detect",
  "debug:supportedLanguages",
  // Index
  "index:indexWorkspace",
  "index:getProgress",
  "index:getStats",
  "index:search",
  "index:searchSymbols",
  "index:getFileSymbols",
  "index:findDefinition",
  "index:findReferences",
  "index:getRelatedCode",
  "index:cancel",
  "index:clear",
  // Dashboard / Plugins / Marketplace
  "dashboard:stats",
  "plugins:list",
  "plugins:verify",
  "plugins:uninstall",
  "plugins:getDir",
  "marketplace:search",
  "marketplace:getExtension",
] as const;

/** renderer → main，单向（ipcMain.on） */
export const SEND_CHANNELS = [
  "ai-chat-stream",
  "ai-chat-stream-with-tools",
  "ai-stream-cancel",
  "ai:completion-stream",
  "log:write",
  "theme:change",
  "window:minimize",
  "window:maximize",
  "window:close",
  "window:showMenu",
] as const;

/** main → renderer 推送（webContents.send） */
export const EVENT_CHANNELS = [
  "ai-stream-token",
  "ai-stream-complete",
  "ai-stream-error",
  "ai-stream-tool-call",
  "ai:completion-stream-token",
  "ai:completion-stream-done",
  "ai:completion-stream-error",
  "terminal:data",
  "terminal:exit",
  "theme:change",
  "fs:fileChanged",
  "agent:testProgress",
  "lsp:notification",
  "index:progress",
  "index:fileIndexed",
  "index:complete",
  "debug:event",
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
] as const;

export type InvokeChannel = (typeof INVOKE_CHANNELS)[number];
export type SendChannel = (typeof SEND_CHANNELS)[number];
export type EventChannel = (typeof EVENT_CHANNELS)[number];

/** invoke 通道契约 */
export interface IPCInvokeChannelMap {
  // 应用 / 窗口 / 日志
  "get-app-version": { params: []; result: string };
  "window:isMaximized": { params: []; result: boolean };
  "log:getPath": { params: []; result: string | null };
  "log:getBuffer": { params: [LogLevel?]; result: LogEntry[] };
  "log:export": { params: []; result: string };

  // AI
  "agent:approval": { params: [ApprovalRequest]; result: ApprovalResponse };
  "providers:list": { params: []; result: IPCResult<{ rows: ProviderView[]; notice: string }> };
  "providers:save": { params: [ProviderDraft]; result: IPCResult<ProviderView[]> };
  "providers:remove": { params: [string]; result: IPCResult<ProviderView[]> };
  "providers:models": { params: [ProviderDraft]; result: IPCResult<string[]> };
  "ai-chat": { params: [{ model: string; messages: ChatMessage[] }]; result: AIChatResult };
  "ai-stats": { params: []; result: AIStatsResult };
  "ai:completion": { params: [CompletionRequest]; result: CompletionResult };
  "ai:completion-settings": { params: []; result: CompletionSettings };
  "ai:completion-settings-set": { params: [Partial<CompletionSettings>]; result: IPCResult };

  // 文件系统
  "fs:setWorkspace": { params: [string]; result: IPCResult };
  "fs:openFolder": { params: []; result: string | null };
  "fs:readDir": { params: [string]; result: IPCResult<FileEntry[]> };
  "fs:readFile": {
    params: [string, EncodingId?];
    result: IPCResult<string> & { encoding?: EncodingId; lossless?: boolean };
  };
  "fs:readFileChunk": { params: [string, number, number]; result: IPCResult<FileChunkData> };
  "fs:getLineCount": { params: [string]; result: IPCResult<number> };
  "fs:writeFile": { params: [string, string, EncodingId?]; result: IPCResult };
  "fs:stat": { params: [string]; result: IPCResult<FileStat> };
  "fs:getEncodings": { params: []; result: EncodingInfo[] };
  "fs:detectEncoding": { params: [string]; result: IPCResult & { encoding?: string } };
  "fs:getAllFiles": { params: [string]; result: IPCResult<FileListEntry[]> };
  "fs:searchInFiles": { params: [SearchInFilesParams]; result: IPCResult<SearchMatch[]> };
  "fs:createFolder": { params: [string]; result: IPCResult };
  "fs:createFile": { params: [string, string?]; result: IPCResult };
  "fs:delete": { params: [string]; result: IPCResult };
  "fs:rename": { params: [string, string]; result: IPCResult };
  "fs:copy": { params: [string, string]; result: IPCResult };
  "fs:exists": { params: [string]; result: IPCResult<boolean> };

  // 设置 / 对话框
  "settings:get": { params: [string]; result: SettingValue | undefined };
  "settings:set": { params: [string, SettingValue]; result: void };
  "dialog:showSaveDialog": {
    params: [SaveDialogOptions];
    result: { canceled: boolean; filePath?: string };
  };
  "dialog:showOpenDialog": {
    params: [OpenDialogOptions];
    result: { canceled: boolean; filePaths: string[] };
  };
  "dialog:showMessageBox": { params: [MessageBoxOptions]; result: { response: number } };

  // 终端
  "terminal:execute": { params: [string, string?]; result: IPCResult<TerminalExecResult> };
  "terminal:cd": { params: [string, string]; result: IPCResult<string> };
  "terminal:pwd": { params: []; result: IPCResult<string> };
  "terminal:create": { params: [TerminalCreateOptions?]; result: IPCResult & { id?: string } };
  "terminal:write": { params: [string, string]; result: IPCResult };
  "terminal:resize": { params: [string, number, number]; result: IPCResult };
  "terminal:close": { params: [string]; result: IPCResult };

  // Git（第一个参数恒为 workspacePath）
  "git:isRepo": { params: [string]; result: IPCResult<boolean> };
  "git:status": { params: [string]; result: IPCResult<GitFileStatus[]> };
  "git:currentBranch": { params: [string]; result: IPCResult<string> };
  "git:branches": { params: [string]; result: IPCResult<GitBranch[]> };
  "git:stage": { params: [string, string[]]; result: IPCResult };
  "git:unstage": { params: [string, string[]]; result: IPCResult };
  "git:commit": { params: [string, string]; result: IPCResult };
  "git:diff": { params: [string, string, boolean]; result: IPCResult<string> };
  "git:checkout": { params: [string, string]; result: IPCResult };
  "git:createBranch": { params: [string, string]; result: IPCResult };
  "git:log": { params: [string, number?]; result: IPCResult<GitCommitLog[]> };
  "git:discard": { params: [string, string]; result: IPCResult };

  // LSP
  "lsp:start": {
    params: [string, LSPStartOptions?];
    result: { success: boolean; capabilities?: Record<string, unknown>; error?: string };
  };
  "lsp:stop": { params: [string]; result: IPCResult };
  "lsp:request": { params: [string, string, unknown]; result: IPCResult<unknown> };
  "lsp:notify": { params: [string, string, unknown]; result: IPCResult };
  "lsp:status": { params: [string]; result: LSPStatus | null };
  "lsp:detect": { params: [string]; result: LSPDetectResult };

  // Debug（返回形状以 debug-handlers.ts 为准：frames/session/sessions/variables/result/breakpoint 直挂，不走 data）
  "debug:start": { params: [DebugConfig]; result: DebugStartResult };
  "debug:stop": { params: [string?]; result: IPCResult };
  "debug:continue": { params: [string?]; result: IPCResult };
  "debug:stepOver": { params: [string?]; result: IPCResult };
  "debug:stepInto": { params: [string?]; result: IPCResult };
  "debug:stepOut": { params: [string?]; result: IPCResult };
  "debug:pause": { params: [string?]; result: IPCResult };
  "debug:restart": { params: [string?]; result: DebugStartResult };
  "debug:setBreakpoints": {
    params: [string, Array<{ line: number; condition?: string }>];
    result: { success: boolean; breakpoints?: DebugBreakpoint[]; error?: string };
  };
  "debug:addBreakpoint": {
    params: [string, number, { condition?: string }?];
    result: { success: boolean; breakpoint?: DebugBreakpoint; error?: string };
  };
  "debug:removeBreakpoint": { params: [string]; result: IPCResult };
  "debug:toggleBreakpoint": { params: [string, number]; result: IPCResult };
  "debug:getBreakpoints": {
    params: [string?];
    result: { success: boolean; breakpoints: DebugBreakpoint[] };
  };
  "debug:getVariables": {
    params: [string?, number?];
    result: { success: boolean; variables?: DebugVariable[]; error?: string };
  };
  "debug:evaluate": {
    params: [string, number?];
    result: { success: boolean; result?: { value: string; type?: string } | null; error?: string };
  };
  "debug:stackTrace": {
    params: [string?];
    result: { success: boolean; frames?: DebugStackFrame[]; error?: string };
  };
  "debug:getSession": {
    params: [string?];
    result: { success: boolean; session?: DebugSessionInfo | null; error?: string };
  };
  "debug:listSessions": {
    params: [];
    result: { success: boolean; sessions?: DebugSessionInfo[]; error?: string };
  };
  "debug:detect": { params: [string]; result: { available: boolean; error?: string } };
  "debug:supportedLanguages": { params: []; result: { languages: string[] } };

  // Index
  "index:indexWorkspace": { params: [string]; result: IPCResult & { message?: string } };
  "index:getProgress": { params: []; result: IndexProgress };
  "index:getStats": { params: []; result: IndexStats };
  "index:search": { params: [IndexSearchQuery]; result: IPCResult<IndexSearchResult> };
  "index:searchSymbols": { params: [string, number?]; result: IPCResult<IndexSymbol[]> };
  "index:getFileSymbols": { params: [string]; result: IPCResult<IndexSymbol[]> };
  "index:findDefinition": { params: [string]; result: IPCResult<IndexSymbol | null> };
  "index:findReferences": { params: [string]; result: IPCResult<IndexReference[]> };
  "index:getRelatedCode": { params: [string, number?]; result: IPCResult<RelatedCodeEntry[]> };
  "index:cancel": { params: []; result: IPCResult };
  "index:clear": { params: []; result: IPCResult };

  // Dashboard / Plugins / Marketplace
  "dashboard:stats": { params: []; result: DashboardStats };
  "plugins:list": { params: []; result: IPCResult<InstalledPluginInfo[]> };
  "plugins:verify": { params: [string]; result: IPCResult<PluginVerifyInfo> };
  "plugins:uninstall": { params: [string]; result: IPCResult };
  "plugins:getDir": { params: []; result: IPCResult<string> };
  "marketplace:search": { params: [SearchParams]; result: IPCResult<SanitizedExtension[]> };
  "marketplace:getExtension": {
    params: [{ namespace?: string; name?: string }];
    result: IPCResult<SanitizedExtension>;
  };
}

/** send 通道契约（renderer → main 单向） */
export interface IPCSendChannelMap {
  "ai-chat-stream": { params: [{ model: string; messages: ChatMessage[]; requestId: string }] };
  "ai-chat-stream-with-tools": {
    params: [{ model: string; messages: ChatMessage[]; tools: ToolSchema[]; requestId: string }];
  };
  "ai-stream-cancel": { params: [{ requestId: string }] };
  "ai:completion-stream": { params: [CompletionRequest & { requestId: string }] };
  "log:write": { params: [LogWriteEntry] };
  "theme:change": { params: [string] };
  "window:minimize": { params: [] };
  "window:maximize": { params: [] };
  "window:close": { params: [] };
  "window:showMenu": { params: [number, number] };
}

/** 事件通道契约（main → renderer 推送，值为 payload 类型；无载荷用 void） */
export interface IPCEventChannelMap {
  "ai-stream-token": StreamTokenData;
  "ai-stream-complete": StreamCompleteData;
  "ai-stream-error": StreamErrorData;
  "ai-stream-tool-call": StreamToolCallData;
  "ai:completion-stream-token": CompletionStreamTokenData;
  "ai:completion-stream-done": CompletionStreamDoneData;
  "ai:completion-stream-error": CompletionStreamErrorData;
  "terminal:data": TerminalDataEvent;
  "terminal:exit": TerminalExitEvent;
  "theme:change": string;
  "fs:fileChanged": { filePath: string; type: string };
  "agent:testProgress": { run: string; stage: "running" | "cleaning" | "revoked" };
  "lsp:notification": LSPNotificationData;
  "index:progress": IndexProgress;
  "index:fileIndexed": IndexFileEvent;
  "index:complete": IndexCompleteStats;
  "debug:event": DebugEventPayload;
  "menu:newFile": void;
  "menu:openFile": string;
  "menu:openFolder": string;
  "menu:save": void;
  "menu:saveAs": void;
  "menu:closeEditor": void;
  "menu:find": void;
  "menu:findInFiles": void;
  "menu:replace": void;
  "menu:commandPalette": void;
  "menu:showExplorer": void;
  "menu:showSearch": void;
  "menu:showGit": void;
  "menu:toggleTerminal": void;
  "menu:toggleAI": void;
  "menu:goToFile": void;
  "menu:goToLine": void;
  "menu:newTerminal": void;
}

// ─── 派生辅助类型 ──────────────────────────────────────

export type InvokeParams<K extends InvokeChannel> = IPCInvokeChannelMap[K]["params"];
export type InvokeResult<K extends InvokeChannel> = IPCInvokeChannelMap[K]["result"];
export type SendParams<K extends SendChannel> = IPCSendChannelMap[K]["params"];
export type EventPayload<K extends EventChannel> = IPCEventChannelMap[K];
/** 推送实参：void 载荷不传参，其余传一个 */
export type EventArgs<K extends EventChannel> = [EventPayload<K>] extends [void]
  ? []
  : [EventPayload<K>];

// ─── 编译期断言：常量表 与 Map 的 key 集合必须完全一致 ──
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
type _InvokeKeysMatch = Expect<Equal<keyof IPCInvokeChannelMap, InvokeChannel>>;
type _SendKeysMatch = Expect<Equal<keyof IPCSendChannelMap, SendChannel>>;
type _EventKeysMatch = Expect<Equal<keyof IPCEventChannelMap, EventChannel>>;
