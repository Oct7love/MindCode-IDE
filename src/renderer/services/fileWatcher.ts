/**
 * FileWatcher - 文件监控服务
 */

import { createNamedLogger } from "../utils/logger";
import type { FileStat, IPCResult } from "@shared/types/ipc";

const log = createNamedLogger("FileWatcher");

export interface FileChangeEvent {
  type: "create" | "change" | "delete" | "rename";
  path: string;
  oldPath?: string;
}
type FileChangeHandler = (event: FileChangeEvent) => void;

/**
 * 本模块探测的 fs.watch / fs.unwatch 在 preload 契约里并不存在（fs 只有
 * readDir/readFile/writeFile/stat/... 见 shared/types/ipc.ts），两个分支运行时恒不成立，
 * 真正跑得通的只有 fs.stat 轮询这条路。这里用显式的"全可选"结构类型替代原来的
 * `window as any`：行为一字不改，但让"这些通道不存在"在类型上看得见。
 * 本模块在 src 内无导入者（01 已登记），M3 评估整体删除。
 */
interface FileWatcherWindow {
  mindcode?: {
    fs?: {
      watch?: (path: string, onChange: (event: FileChangeEvent) => void) => Promise<void>;
      unwatch?: (path: string) => Promise<void>;
      stat?: (path: string) => Promise<IPCResult<FileStat> | undefined>;
    };
  };
}
const win = window as unknown as FileWatcherWindow;

class FileWatcher {
  private watchers = new Map<string, { path: string; handlers: Set<FileChangeHandler> }>();
  private globalHandlers = new Set<FileChangeHandler>();
  private pollInterval = 2000;
  private pollTimers = new Map<string, NodeJS.Timeout>();

  /** 监控文件变化 */
  watch(path: string, handler: FileChangeHandler): () => void {
    if (!this.watchers.has(path)) {
      this.watchers.set(path, { path, handlers: new Set() });
      this.startWatching(path);
    }
    this.watchers.get(path)!.handlers.add(handler);
    return () => this.unwatch(path, handler);
  }

  /** 取消监控 */
  unwatch(path: string, handler?: FileChangeHandler): void {
    const watcher = this.watchers.get(path);
    if (!watcher) return;
    if (handler) {
      watcher.handlers.delete(handler);
      if (watcher.handlers.size === 0) this.stopWatching(path);
    } else this.stopWatching(path);
  }

  /** 全局监控 */
  onAnyChange(handler: FileChangeHandler): () => void {
    this.globalHandlers.add(handler);
    return () => this.globalHandlers.delete(handler);
  }

  private async startWatching(path: string): Promise<void> {
    // 使用 IPC 注册文件监控
    if (win.mindcode?.fs?.watch) {
      try {
        await win.mindcode.fs.watch(path, (event: FileChangeEvent) => this.emit(event));
        return;
      } catch (e) {
        log.warn("IPC watch failed, using polling:", e);
      }
    }

    // 回退到轮询模式
    let lastMtime = await this.getFileMtime(path);
    const timer = setInterval(async () => {
      const currentMtime = await this.getFileMtime(path);
      if (currentMtime !== lastMtime) {
        lastMtime = currentMtime;
        this.emit({ type: currentMtime ? "change" : "delete", path });
      }
    }, this.pollInterval);
    this.pollTimers.set(path, timer);
  }

  private stopWatching(path: string): void {
    this.watchers.delete(path);
    const timer = this.pollTimers.get(path);
    if (timer) {
      clearInterval(timer);
      this.pollTimers.delete(path);
    }
    if (win.mindcode?.fs?.unwatch) {
      win.mindcode.fs.unwatch(path).catch((e: unknown) => {
        log.warn("unwatch 失败，回调可能残留:", path, e);
      });
    }
  }

  private async getFileMtime(path: string): Promise<number | null> {
    try {
      if (win.mindcode?.fs?.stat) {
        const stat = await win.mindcode.fs.stat(path);
        // fs:stat 返回 IPCResult<FileStat>，mtime 在 data 内且为 ISO 字符串（契约 FileStat.mtime: string）
        const iso = stat?.data?.mtime;
        return typeof iso === "string" ? Date.parse(iso) : null;
      }
    } catch {
      return null;
    }
    return null;
  }

  private emit(event: FileChangeEvent): void {
    const watcher = this.watchers.get(event.path);
    if (!watcher) return; // 已 unwatch，忽略残留回调
    watcher.handlers.forEach((h) => {
      try {
        h(event);
      } catch (e) {
        log.error("handler error:", e);
      }
    });
    this.globalHandlers.forEach((h) => {
      try {
        h(event);
      } catch (e) {
        log.error("global handler error:", e);
      }
    });
  }

  /** 检查文件是否被外部修改 */
  async checkExternalChange(path: string, knownMtime: number): Promise<boolean> {
    const currentMtime = await this.getFileMtime(path);
    return currentMtime !== null && currentMtime !== knownMtime;
  }

  destroy(): void {
    this.pollTimers.forEach((timer) => clearInterval(timer));
    this.pollTimers.clear();
    this.watchers.clear();
    this.globalHandlers.clear();
  }
}

export const fileWatcher = new FileWatcher();
export default fileWatcher;
