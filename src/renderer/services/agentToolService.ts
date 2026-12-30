/**
 * Agent Tool Service - 增强版工具执行引擎
 *
 * 超越 Cursor 的核心差异化:
 * 1. 安全检查 - isToolCallBlocked 权限验证
 * 2. 检查点 - 写入前自动备份，失败可回滚
 * 3. 结果截断 - 防止大结果溢出 AI 上下文窗口
 * 4. 审计日志 - 所有工具调用可追溯
 * 5. 智能重试 - 临时失败自动重试
 */

import { pathSegments, resolveWorkspacePath } from "../utils/paths";
import { isToolCallBlocked } from "../../core/ai/tools/schemas";
import { getLSPClient } from "../../core/lsp/client";
import type { DocumentSymbol } from "../../core/lsp/types";
import { useFileStore } from "../stores/useFileStore";
import type { EncodingId } from "../../shared/types/encoding";

// ==================== Types ====================

/** 工具调用实参：来自模型输出的 JSON，键固定为字符串，值需逐个收窄 */
export type ToolArgs = Record<string, unknown>;

export function argString(args: ToolArgs, key: string, fallback = ""): string {
  const v = args[key];
  return typeof v === "string" ? v : fallback;
}
/**
 * 读取数值实参，逐字复刻原先各调用点的 `args[key] || fallback` 再参与算术运算：
 * - `||` 作用在**原值**的真假上（数字 0、""、null、undefined、NaN 回落；字符串 "0" 是真值）；
 * - 随后按 JS 隐式转换取数（模型发 `{"line":"5"}` 时原先 `"5" - 1 === 4`，必须仍当 5 用）。
 *
 * 唯一的收敛：无法转成有限数的值（如 "abc"）返回 fallback，原先会把 NaN 传给下游。
 */
export function argNumber(args: ToolArgs, key: string, fallback: number): number {
  const n = Number(args[key] || fallback);
  return Number.isFinite(n) ? n : fallback;
}
/**
 * 读取布尔实参。唯一调用点是 git:diff 的 staged：原先把原值透传，preload 做 `staged || false`，
 * 主进程只做 `staged ? ... : ...` 的真假判断，所以非布尔值取其真假（含字符串 "false" 判真）。
 */
export function argBoolean(args: ToolArgs, key: string, fallback = false): boolean {
  const v = args[key];
  if (typeof v === "boolean") return v;
  return v === undefined ? fallback : Boolean(v);
}

export interface ToolResult {
  success: boolean;
  data?: unknown;
  error?: string;
  /** 写文件之前留的备份 */
  checkpointId?: string;
}

export interface ToolCallRecord {
  id: string;
  tool: string;
  args: ToolArgs;
  result: ToolResult;
  duration: number;
  timestamp: number;
  checkpointId?: string;
}

export interface WriteApproval {
  workspace: string | null;
  path: string;
  content: string;
  original: string | null;
  encoding?: EncodingId;
}

export interface CheckpointEntry {
  id: string;
  filePath: string;
  workspace?: string | null;
  originalContent: string;
  writtenContent?: string;
  /** 原来的编码；读的时候没说就是 UTF-8 */
  encoding?: EncodingId;
  lossless?: boolean;
  timestamp: number;
}

/** 解码时遇到不认识的字节，会换成这个字符 */
const UNREADABLE = "\uFFFD";

import { withLineEndingsOf } from "../../shared/agentPermissions";

/** 从 unknown error 中安全提取 message */
function getErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

// ==================== Constants ====================

const MAX_RESULT_SIZE = 15000; // 工具结果最大字符数
const MAX_FILE_LINES_INLINE = 500; // 内联返回最大行数
const MAX_FILE_SIZE_INLINE = 50000; // 内联返回最大字节数
const MAX_SEARCH_RESULTS = 30; // 搜索最大结果数
const MAX_RETRY_COUNT = 2; // 最大重试次数

// ==================== Service ====================

export class AgentToolService {
  private workspaceRoot: string | null = null;
  private checkpoints: Map<string, CheckpointEntry> = new Map();
  private auditLog: ToolCallRecord[] = [];
  private getActiveFile: (() => { path: string; content: string } | null) | null = null;

  private readonly reviewListeners = new Set<
    (ids: string[], action: "written" | "kept" | "restored") => void
  >();
  subscribeCheckpoints(
    listener: (ids: string[], action: "written" | "kept" | "restored") => void,
  ): () => void {
    this.reviewListeners.add(listener);
    return () => {
      this.reviewListeners.delete(listener);
    };
  }

  /** 更新上下文 */
  setContext(opts: {
    workspaceRoot: string | null;
    getActiveFile?: () => { path: string; content: string } | null;
  }): void {
    this.workspaceRoot = opts.workspaceRoot;
    if (opts.getActiveFile) this.getActiveFile = opts.getActiveFile;
  }

  async checkReview(args: ToolArgs): Promise<string> {
    const error = this.preflight(args);
    if (error) return error;
    const path = argString(args, "path");
    const previous = this.getCheckpoints()
      .reverse()
      .find((cp) => cp.filePath === this.resolvePath(path));
    if (previous) {
      const current = await this.createCheckpoint(path);
      if (
        !current ||
        current.originalContent !== previous.writtenContent ||
        current.encoding !== previous.encoding
      )
        return "文件有变化，请先审阅之前的修改";
    }
    return this.preflight(args);
  }
  private preflight(args: ToolArgs): string {
    const file = this.resolvePath(argString(args, "path"));
    if (useFileStore.getState().openFiles.some((f) => f.path === file && f.isDirty))
      return "编辑器有未保存的修改，请先保存";
    if (this.checkpoints.size >= 50) return "待审阅记录已满，请先处理已有修改再写入";
    return "";
  }
  async execute(
    name: string,
    args: ToolArgs,
    approval?: WriteApproval,
    commit?: () => Promise<ToolResult>,
  ): Promise<ToolResult> {
    const startTime = Date.now();

    // 1. 安全检查
    const blockCheck = isToolCallBlocked(name, args);
    if (blockCheck.blocked) {
      return this.logAndReturn(name, args, startTime, {
        success: false,
        error: `[安全] ${blockCheck.reason}`,
      });
    }

    // 2. 检查点（写入操作前备份）
    const path = name === "workspace_writeFile" ? argString(args, "path") : "";
    const root = this.workspaceRoot;
    const checkpoint = path ? await this.createCheckpoint(path) : undefined;
    if (approval) {
      // 只允许在用户刚审阅过的文件版本上应用这一次差异。新建也必须再次确认文件不存在。
      const exists = !checkpoint ? await window.mindcode?.fs?.exists?.(approval.path) : undefined;
      if (
        !path ||
        root !== approval.workspace ||
        approval.path !== this.resolvePath(path) ||
        approval.content !== args.content ||
        approval.original !== (checkpoint?.originalContent ?? null) ||
        approval.encoding !== checkpoint?.encoding ||
        (!checkpoint && (!exists?.success || exists.data !== false))
      )
        return { success: false, error: "待写入的文件或内容已变化，请重新预览并确认" };
    }
    if (path && root !== this.workspaceRoot)
      return { success: false, error: "项目已切换，请重新确认" };
    if (checkpoint) {
      checkpoint.workspace = root;
      if (this.checkpoints.size >= 50)
        return { success: false, error: "待审阅记录已满，请先处理已有修改再写入" };
      const prev = this.getCheckpoints()
        .reverse()
        .find((cp) => cp.filePath === checkpoint.filePath);
      if (
        prev &&
        (prev.writtenContent !== checkpoint.originalContent ||
          prev.encoding !== checkpoint.encoding)
      )
        return { success: false, error: "上次写入后文件已有变化，请先审阅之前的修改" };
    }

    // 3. 执行工具（带重试）
    let result: ToolResult;
    let attempts = 0;
    while (attempts <= MAX_RETRY_COUNT) {
      try {
        if (commit) {
          const reason = this.preflight(args);
          if (!approval || reason) return { success: false, error: reason || "未确认文件版本" };
          if (checkpoint)
            checkpoint.writtenContent = withLineEndingsOf(
              checkpoint.originalContent,
              approval.content,
            );
          result = await commit();
        } else result = await this.executeHandler(name, args, checkpoint);
        break;
      } catch (e: unknown) {
        attempts++;
        if (attempts > MAX_RETRY_COUNT) {
          result = {
            success: false,
            error: `执行失败 (${attempts} 次尝试): ${getErrorMessage(e)}`,
          };
          break;
        }
        // 只对临时错误重试
        if (path || name === "terminal_execute" || !this.isRetryable(e)) {
          result = { success: false, error: getErrorMessage(e) };
          break;
        }
        await this.delay(500 * attempts); // 指数退避
      }
    }

    // 4. 截断大结果
    result = this.truncateResult(result!);

    // 只有成功写入后才出现待审阅项，避免把正在写入或失败的文件列为可还原。
    const checkpointId = result.success ? checkpoint?.id : undefined;
    if (checkpoint && checkpointId) {
      if (checkpoint.writtenContent !== undefined)
        this.syncEditor(checkpoint.filePath, checkpoint.writtenContent, checkpoint.encoding);
      this.checkpoints.set(checkpointId, checkpoint);
      this.reviewListeners.forEach((notify) => notify([checkpointId], "written"));
    }
    // 5. 审计日志
    this.logAndReturn(name, args, startTime, result, checkpointId);
    return checkpointId ? { ...result, checkpointId } : result;
  }

  /** 回滚到检查点 */
  async rollback(checkpointId: string): Promise<ToolResult> {
    const checkpoint = this.checkpoints.get(checkpointId);
    if (!checkpoint) {
      return { success: false, error: `检查点不存在: ${checkpointId}` };
    }

    try {
      const { filePath, originalContent, encoding } = checkpoint;
      const ordered = [...this.checkpoints.values()];
      const related = ordered
        .slice(ordered.indexOf(checkpoint))
        .filter((cp) => cp.filePath === filePath);
      const latest = related.at(-1);
      const now = await window.mindcode?.fs?.readFile?.(filePath, latest?.encoding);
      if (
        this.checkpoints.get(checkpointId) !== checkpoint ||
        (checkpoint.workspace !== undefined && checkpoint.workspace !== this.workspaceRoot) ||
        useFileStore.getState().openFiles.some((f) => f.path === filePath && f.isDirty) ||
        this.getCheckpoints()
          .filter((cp) => cp.filePath === filePath)
          .at(-1) !== latest ||
        !now?.success ||
        now.lossless === false ||
        now.data !== latest?.writtenContent ||
        (latest?.encoding && now.encoding && now.encoding !== latest.encoding)
      ) {
        return { success: false, error: "文件在写入后又有变化，未还原。请先检查磁盘上的内容。" };
      }
      const result = await this.put(filePath, originalContent, encoding);
      if (result.success) {
        this.syncEditor(filePath, originalContent, encoding);
        const ids = related.map((cp) => cp.id);
        ids.forEach((id) => this.checkpoints.delete(id));
        this.reviewListeners.forEach((notify) => notify(ids, "restored"));
        return { success: true, data: { rolledBack: checkpoint.filePath } };
      }
      return { success: false, error: "回滚写入失败" };
    } catch (e: unknown) {
      return { success: false, error: `回滚失败: ${getErrorMessage(e)}` };
    }
  }

  /** 回滚所有未确认的检查点 */
  async rollbackAll(): Promise<ToolResult[]> {
    const results: ToolResult[] = [];
    for (const [id] of this.checkpoints) {
      results.push(await this.rollback(id));
    }
    return results;
  }

  /** 确认检查点（清除备份） */
  confirmCheckpoint(checkpointId: string): void {
    if (this.checkpoints.delete(checkpointId))
      this.reviewListeners.forEach((notify) => notify([checkpointId], "kept"));
  }

  /** 获取审计日志 */
  getAuditLog(): ToolCallRecord[] {
    return [...this.auditLog];
  }

  /** 清空审计日志 */
  clearAuditLog(): void {
    this.auditLog = [];
  }

  /** 获取检查点列表 */
  getCheckpoints(): CheckpointEntry[] {
    return Array.from(this.checkpoints.values());
  }

  // ==================== Private Methods ====================

  private resolvePath(p: string): string {
    return resolveWorkspacePath(p, this.workspaceRoot);
  }

  private async createCheckpoint(path: string): Promise<CheckpointEntry | undefined> {
    try {
      const fullPath = this.resolvePath(path);
      const existing = await window.mindcode?.fs?.readFile?.(fullPath);
      if (existing?.success && existing.data !== undefined) {
        const id = `cp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        return {
          id,
          filePath: fullPath,
          originalContent: existing.data,
          encoding: existing.encoding,
          lossless: existing.lossless,
          timestamp: Date.now(),
        };
      }
    } catch {
      // 新文件，无需检查点
    }
    return undefined;
  }

  // 不能仅依赖文件监听。短时间内的保存与还原可能被合并成一次通知。
  private syncEditor(path: string, content: string, encoding?: EncodingId): void {
    const store = useFileStore.getState();
    const file = store.openFiles.find((f) => f.path === path && !f.isPreview);
    if (file && !file.isDirty && file.content !== content)
      store.reloadFromDisk(file.id, content, encoding);
  }

  private async put(path: string, text: string, encoding?: EncodingId): Promise<ToolResult> {
    const write = window.mindcode?.fs?.writeFile;
    if (!write) return { success: false, error: "写入失败" };
    return encoding && encoding !== "utf8" ? write(path, text, encoding) : write(path, text);
  }

  /**
   * 新文件要放的文件夹还没有：建好它。先往上找到已经有的那一层，确认它真的在工作区里——
   * 它可能是指到外面的符号链接，而主进程只对存在的路径解析真实位置，直接建就会建到外面去。
   */
  private async makeFolderFor(path: string): Promise<ToolResult> {
    const fs = window.mindcode?.fs;
    /** 上一级目录，到顶时是空串 */
    const above = (p: string): string => {
      const name = pathSegments(p).pop() ?? "";
      return p.slice(0, Math.max(0, p.length - name.length - 1));
    };
    const folder = above(path);
    // 带 .. 的不建：经过还不存在的目录时，主进程校验的位置和系统真正走到的可能不是同一处
    if (pathSegments(path).includes("..")) {
      return { success: false, error: `文件夹不存在：${folder}` };
    }
    for (let at = folder; at; at = above(at)) {
      const found = await fs?.exists?.(at);
      if (!found?.success) return { success: false, error: found?.error ?? "写入失败" };
      if (found.data) return (await fs?.createFolder?.(folder)) ?? { success: false };
    }
    return { success: false, error: "写入失败" };
  }

  /**
   * 写文件。换行符和编码跟着原来的文件走：模型写出来的都是 \n 和 UTF-8，照写回去，Windows 换行或
   * GBK 的文件会整份变样，而确认时用户看到的只是其中几行改动。
   */
  private async writeFile(args: ToolArgs, original?: CheckpointEntry): Promise<ToolResult> {
    // content 是 schema 必填项；缺失时不落盘（原先会把 undefined 送到主进程并由 fs 抛错失败）
    const content = args.content;
    if (typeof content !== "string") return { success: false, error: "写入失败" };
    const path = this.resolvePath(argString(args, "path"));

    if (useFileStore.getState().openFiles.some((f) => f.path === path && f.isDirty))
      return { success: false, error: "文件有未保存的编辑，请先处理后重新确认" };
    if (!original) {
      const result = await this.put(path, content);
      if (result.success || !/ENOENT/.test(result.error ?? "")) return result;
      const folder = await this.makeFolderFor(path);
      return folder.success ? this.put(path, content) : folder;
    }

    const { originalContent, encoding } = original;
    // 有读不出来的字符，说明编码认错了，手里的“原内容”已经残缺：写进去会毁掉文件，撤销也还原不了。一个字节都不能写
    if (original.lossless === false || originalContent.includes(UNREADABLE)) {
      return {
        success: false,
        error:
          "没有写入：这个文件的编码认不准，有些字符读不出来，改写会损坏它。先把它转成 UTF-8 再改",
      };
    }
    const text = withLineEndingsOf(originalContent, content);
    original.writtenContent = text;
    const result = await this.put(path, text, encoding);
    // GBK 这类编码存不下所有字符，存不下的会悄悄变成问号：读回来对一遍，对不上就恢复原样
    if (result.success && encoding && !encoding.startsWith("utf")) {
      const written = await window.mindcode?.fs?.readFile?.(path, encoding);
      if (written?.data !== text) {
        const restored = await this.put(path, originalContent, encoding);
        if (!restored.success)
          return {
            success: false,
            error: "原编码无法保存新内容，恢复原文件失败，请立即核对磁盘文件。",
          };
        return {
          success: false,
          error: `没有写入：这个文件是 ${encoding.toUpperCase()} 编码，新内容里有它存不下的字符`,
        };
      }
    }
    return result;
  }

  private async executeHandler(
    name: string,
    args: ToolArgs,
    checkpoint?: CheckpointEntry,
  ): Promise<ToolResult> {
    switch (name) {
      case "workspace_listDir":
        return (
          (await window.mindcode?.fs?.readDir?.(this.resolvePath(argString(args, "path")))) || {
            success: false,
            error: "API 不可用",
          }
        );

      case "workspace_readFile":
        return await this.handleReadFile(args);

      case "workspace_writeFile":
        return await this.writeFile(args, checkpoint);

      case "workspace_search":
        return await this.handleSearch(args);

      case "codebase_semantic":
        return await this.handleSemanticSearch(args);

      case "editor_getActiveFile": {
        const f = this.getActiveFile?.();
        return { success: true, data: f ? { path: f.path, content: f.content } : null };
      }

      case "editor_getSelection": {
        const sel = window.getSelection?.()?.toString() || "";
        return { success: true, data: { text: sel } };
      }

      case "terminal_execute": {
        const cwd = argString(args, "cwd");
        if (cwd) {
          // 主进程遇到不存在的目录会改在应用自己的目录里执行，和确认卡片上写的不是一处。
          // fs:exists 按真实路径判断，符号链接指到工作区外的也在这里拦下
          const found = await window.mindcode?.fs?.exists?.(this.resolvePath(cwd));
          if (!found?.success || !found.data) {
            return { success: false, error: `目录不存在，或者不在当前工作区里：${cwd}` };
          }
        }
        return (
          (await window.mindcode?.terminal?.execute?.(
            argString(args, "command"),
            cwd ? this.resolvePath(cwd) : this.workspaceRoot || undefined,
          )) || { success: false, error: "终端不可用" }
        );
      }

      case "diagnostics_getLogs":
        return { success: true, data: { logs: "暂无日志", hint: "日志服务开发中" } };

      case "git_status":
        return (
          (await window.mindcode?.git?.status?.(this.workspaceRoot || "")) || {
            success: false,
            error: "Git 不可用",
          }
        );

      case "git_diff":
        return (
          (await window.mindcode?.git?.diff?.(
            this.workspaceRoot || "",
            argString(args, "path"),
            argBoolean(args, "staged"),
          )) || { success: false, error: "Git 不可用" }
        );

      // ==================== LSP 工具 ====================

      case "lsp_hover":
        return await this.handleLSPHover(args);

      case "lsp_definition":
        return await this.handleLSPDefinition(args);

      case "lsp_references":
        return await this.handleLSPReferences(args);

      case "lsp_symbols":
        return await this.handleLSPSymbols(args);

      case "lsp_diagnostics":
        return await this.handleLSPDiagnostics(args);

      case "lsp_completions":
        return await this.handleLSPCompletions(args);

      default:
        return { success: false, error: `未知工具: ${name}` };
    }
  }

  /** 智能文件读取 - 大文件返回摘要 */
  private async handleReadFile(args: ToolArgs): Promise<ToolResult> {
    const fullPath = this.resolvePath(argString(args, "path"));
    const res = await window.mindcode?.fs?.readFile?.(fullPath);
    if (!res?.success) return res || { success: false, error: "读取失败" };

    let content = res.data || "";
    const lines = content.split("\n");
    const totalLines = lines.length;

    // 行范围截取
    // 真假判断作用在原值上（字符串 "0" 为真），与原表达式一致
    if (args.startLine || args.endLine) {
      const start = Math.max(0, argNumber(args, "startLine", 1) - 1);
      const end = Math.min(totalLines, argNumber(args, "endLine", totalLines));
      content = lines.slice(start, end).join("\n");
      return { success: true, data: { content, startLine: start + 1, endLine: end, totalLines } };
    }

    // 大文件：返回结构摘要 + 首尾
    if (content.length > MAX_FILE_SIZE_INLINE || totalLines > MAX_FILE_LINES_INLINE) {
      const summary = this.generateFileSummary(fullPath, lines);
      return {
        success: true,
        data: {
          summary,
          totalLines,
          totalChars: content.length,
          hint: `文件过大 (${totalLines} 行)。使用 startLine/endLine 读取特定部分。`,
        },
      };
    }

    return { success: true, data: { content, totalLines } };
  }

  /** 搜索 - 限制结果数量 */
  private async handleSearch(args: ToolArgs): Promise<ToolResult> {
    const searchParams: {
      workspacePath: string;
      query: string;
      maxResults: number;
      glob?: string;
    } = {
      workspacePath: this.workspaceRoot || "",
      query: argString(args, "query"),
      maxResults: Math.min(argNumber(args, "maxResults", MAX_SEARCH_RESULTS), MAX_SEARCH_RESULTS),
    };
    const glob = argString(args, "glob");
    if (glob) searchParams.glob = glob;
    const result = await window.mindcode?.fs?.searchInFiles?.(searchParams);
    return result || { success: false, error: "搜索失败" };
  }

  /** 语义搜索 */
  private async handleSemanticSearch(args: ToolArgs): Promise<ToolResult> {
    try {
      const results = await window.mindcode?.index?.getRelatedCode?.(
        argString(args, "query"),
        argNumber(args, "topK", 5),
      );
      if (!results?.success) {
        return { success: false, error: "语义搜索失败。代码索引可能未构建，请先打开工作区。" };
      }
      return { success: true, data: results.data };
    } catch {
      return { success: false, error: "语义搜索服务不可用" };
    }
  }

  // ==================== LSP Handlers ====================

  /** 解析文件路径 → LSP 语言 + URI */
  private resolveFileForLSP(filePath: string): { language: string; uri: string } | null {
    const ext = filePath.split(".").pop()?.toLowerCase() || "";
    const langMap: Record<string, string> = {
      ts: "typescript",
      tsx: "typescript",
      js: "javascript",
      jsx: "javascript",
      py: "python",
      rs: "rust",
      go: "go",
      c: "c",
      cpp: "cpp",
      h: "c",
      hpp: "cpp",
    };
    const language = langMap[ext];
    if (!language) return null;
    const resolved = this.resolvePath(filePath);
    const uri = `file:///${resolved.replace(/\\/g, "/")}`;
    return { language, uri };
  }

  /** LSP Hover — 获取符号类型信息 */
  private async handleLSPHover(args: ToolArgs): Promise<ToolResult> {
    const info = this.resolveFileForLSP(argString(args, "path"));
    if (!info) return { success: false, error: "不支持的文件类型" };
    const client = getLSPClient(info.language);
    if (!client || client.getState() !== "running")
      return { success: false, error: `LSP 未运行: ${info.language}` };
    try {
      const hover = await client.getHover(info.uri, {
        line: argNumber(args, "line", 1) - 1,
        character: argNumber(args, "column", 1) - 1,
      });
      if (!hover) return { success: true, data: null };
      const contents = typeof hover.contents === "string" ? hover.contents : hover.contents.value;
      return { success: true, data: { contents, range: hover.range } };
    } catch (e: unknown) {
      return { success: false, error: getErrorMessage(e) };
    }
  }

  /** LSP Definition — 跳转定义 */
  private async handleLSPDefinition(args: ToolArgs): Promise<ToolResult> {
    const info = this.resolveFileForLSP(argString(args, "path"));
    if (!info) return { success: false, error: "不支持的文件类型" };
    const client = getLSPClient(info.language);
    if (!client || client.getState() !== "running")
      return { success: false, error: `LSP 未运行: ${info.language}` };
    try {
      const result = await client.getDefinition(info.uri, {
        line: argNumber(args, "line", 1) - 1,
        character: argNumber(args, "column", 1) - 1,
      });
      if (!result) return { success: true, data: null };
      const locations = Array.isArray(result) ? result : [result];
      return {
        success: true,
        data: locations.map((l) => ({
          uri: l.uri,
          line: l.range.start.line + 1,
          column: l.range.start.character + 1,
        })),
      };
    } catch (e: unknown) {
      return { success: false, error: getErrorMessage(e) };
    }
  }

  /** LSP References — 查找引用 */
  private async handleLSPReferences(args: ToolArgs): Promise<ToolResult> {
    const info = this.resolveFileForLSP(argString(args, "path"));
    if (!info) return { success: false, error: "不支持的文件类型" };
    const client = getLSPClient(info.language);
    if (!client || client.getState() !== "running")
      return { success: false, error: `LSP 未运行: ${info.language}` };
    try {
      const refs = await client.getReferences(info.uri, {
        line: argNumber(args, "line", 1) - 1,
        character: argNumber(args, "column", 1) - 1,
      });
      return {
        success: true,
        data: refs.map((r) => ({
          uri: r.uri,
          line: r.range.start.line + 1,
          column: r.range.start.character + 1,
        })),
      };
    } catch (e: unknown) {
      return { success: false, error: getErrorMessage(e) };
    }
  }

  /** LSP Symbols — 文档符号列表 */
  private async handleLSPSymbols(args: ToolArgs): Promise<ToolResult> {
    const info = this.resolveFileForLSP(argString(args, "path"));
    if (!info) return { success: false, error: "不支持的文件类型" };
    const client = getLSPClient(info.language);
    if (!client || client.getState() !== "running")
      return { success: false, error: `LSP 未运行: ${info.language}` };
    try {
      const symbols = await client.getDocumentSymbols(info.uri);
      interface FlatSymbol {
        name: string;
        kind: number;
        line: number;
        depth: number;
      }
      const flatten = (syms: DocumentSymbol[], depth = 0): FlatSymbol[] =>
        syms.flatMap((s) => [
          { name: s.name, kind: s.kind, line: s.range.start.line + 1, depth },
          ...(s.children ? flatten(s.children, depth + 1) : []),
        ]);
      return { success: true, data: flatten(symbols) };
    } catch (e: unknown) {
      return { success: false, error: getErrorMessage(e) };
    }
  }

  /** LSP Diagnostics — 获取文件诊断 */
  private async handleLSPDiagnostics(args: ToolArgs): Promise<ToolResult> {
    const info = this.resolveFileForLSP(argString(args, "path"));
    if (!info) return { success: false, error: "不支持的文件类型" };
    const client = getLSPClient(info.language);
    if (!client || client.getState() !== "running")
      return { success: false, error: `LSP 未运行: ${info.language}` };
    try {
      const diags = await client.getDiagnostics(info.uri);
      const severityMap: Record<number, string> = {
        1: "error",
        2: "warning",
        3: "info",
        4: "hint",
      };
      return {
        success: true,
        data: diags.map((d) => ({
          message: d.message,
          severity: severityMap[d.severity || 4] || "hint",
          line: d.range.start.line + 1,
          column: d.range.start.character + 1,
          code: d.code,
          source: d.source,
        })),
      };
    } catch (e: unknown) {
      return { success: false, error: getErrorMessage(e) };
    }
  }

  /** LSP Completions — 获取补全建议 */
  private async handleLSPCompletions(args: ToolArgs): Promise<ToolResult> {
    const info = this.resolveFileForLSP(argString(args, "path"));
    if (!info) return { success: false, error: "不支持的文件类型" };
    const client = getLSPClient(info.language);
    if (!client || client.getState() !== "running")
      return { success: false, error: `LSP 未运行: ${info.language}` };
    try {
      const items = await client.getCompletion(info.uri, {
        line: argNumber(args, "line", 1) - 1,
        character: argNumber(args, "column", 1) - 1,
      });
      return {
        success: true,
        data: items.slice(0, argNumber(args, "maxItems", 20)).map((i) => ({
          label: i.label,
          kind: i.kind,
          detail: i.detail,
          insertText: i.insertText,
        })),
      };
    } catch (e: unknown) {
      return { success: false, error: getErrorMessage(e) };
    }
  }

  /** 生成文件结构摘要 */
  private generateFileSummary(path: string, lines: string[]): string {
    const ext = path.split(".").pop()?.toLowerCase() || "";
    let summary = `文件: ${path.split(/[/\\]/).pop()} (${lines.length} 行)\n\n`;

    // 提取代码结构
    const codeExts = ["ts", "tsx", "js", "jsx", "py", "java", "go", "rs", "c", "cpp", "cs"];
    if (codeExts.includes(ext)) {
      const structures: string[] = [];
      for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (
          t.match(
            /^(export\s+)?(default\s+)?(class|interface|type|enum|function|const|async\s+function|abstract\s+class)\s+\w+/,
          )
        ) {
          structures.push(`L${i + 1}: ${t.slice(0, 100)}`);
        }
      }
      if (structures.length) {
        summary += `[结构 (${structures.length} 个定义)]\n${structures.slice(0, 40).join("\n")}\n\n`;
      }
    }

    // 首尾内容
    const headLines = Math.min(40, lines.length);
    const tailLines = Math.min(15, Math.max(0, lines.length - headLines));
    summary += `[开头 ${headLines} 行]\n${lines.slice(0, headLines).join("\n")}`;
    if (tailLines > 0) {
      summary += `\n\n... (省略 ${lines.length - headLines - tailLines} 行) ...\n\n[结尾 ${tailLines} 行]\n${lines.slice(-tailLines).join("\n")}`;
    }

    return summary;
  }

  /** 截断过大的工具结果 */
  truncateResult(result: ToolResult): ToolResult {
    if (!result.success || !result.data) return result;

    const serialized = typeof result.data === "string" ? result.data : JSON.stringify(result.data);

    if (serialized.length <= MAX_RESULT_SIZE) return result;

    // 截断并添加提示
    const truncated = serialized.slice(0, MAX_RESULT_SIZE);
    return {
      success: true,
      data:
        typeof result.data === "string"
          ? truncated + `\n\n[结果已截断，原始长度 ${serialized.length} 字符。请使用更精确的查询。]`
          : { _truncated: true, _originalSize: serialized.length, preview: truncated },
    };
  }

  /** 判断错误是否可重试 */
  private isRetryable(error: unknown): boolean {
    const msg = getErrorMessage(error).toLowerCase();
    return msg.includes("timeout") || msg.includes("network") || msg.includes("econnreset");
  }

  /** 记录审计日志并返回结果 */
  private logAndReturn(
    name: string,
    args: ToolArgs,
    startTime: number,
    result: ToolResult,
    checkpointId?: string,
  ): ToolResult {
    const record: ToolCallRecord = {
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tool: name,
      args,
      result,
      duration: Date.now() - startTime,
      timestamp: Date.now(),
      checkpointId,
    };
    this.auditLog.push(record);

    // 保持审计日志在合理范围
    if (this.auditLog.length > 200) {
      this.auditLog = this.auditLog.slice(-100);
    }

    return result;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// 单例
export const agentToolService = new AgentToolService();
