/**
 * 主进程日志初始化
 * - 挂载 FileTransport 到全局 logger
 * - 注册 IPC 通道接收 renderer 日志
 * - 进程退出时刷写缓冲
 */

import { app } from "electron";
import * as path from "path";
import { logger } from "../core/logger";
import type { LogLevel } from "../core/logger";
import { FileTransport } from "../core/logger/file-transport";
import { typedHandle, typedOn } from "./ipc/_typed";

let fileTransport: FileTransport | null = null;

/** 合法日志级别白名单（防止渲染进程传入任意字符串触发动态方法调用） */
const VALID_LOG_LEVELS: ReadonlySet<LogLevel> = new Set<LogLevel>([
  "debug",
  "info",
  "warn",
  "error",
]);

/** 初始化主进程日志（在 app.whenReady 后调用） */
export function initLogging(isDev: boolean): void {
  // 开发模式输出 debug，生产模式输出 info
  logger.setLevel(isDev ? "debug" : "info");

  // 挂载文件 Transport
  const logDir = path.join(app.getPath("userData"), "logs");
  fileTransport = new FileTransport({ dir: logDir });
  logger.addTransport(fileTransport);

  // 注册 IPC 通道：renderer → main 日志转发
  typedOn("log:write", (_event, entry) => {
    // 校验 level 合法，非法值回退到 info，避免 logger[任意字符串] 动态方法调用。
    const level: LogLevel = VALID_LOG_LEVELS.has(entry.level) ? entry.level : "info";
    // 直接写入 logger（会同时输出到控制台和文件）
    const prevTrace = logger.getTraceId();
    if (entry.traceId) logger.setTraceId(entry.traceId);
    logger[level](entry.message, entry.data, entry.source ?? "renderer");
    logger.setTraceId(prevTrace);
  });

  // 导出日志接口（供 Help > Export Logs 功能使用）
  typedHandle("log:getPath", () => fileTransport?.getLogPath() ?? null);
  typedHandle("log:getBuffer", (_event, level) => logger.getBuffer(level));
  typedHandle("log:export", () => logger.export());

  // 进程退出时刷写。挂在 will-quit 而非 before-quit：退出可能在未保存确认里被取消，过早关闭会丢掉之后的日志
  app.on("will-quit", () => {
    logger.info("应用退出", undefined, "main");
    fileTransport?.close();
  });

  logger.info(
    `日志系统初始化完成 (dir=${logDir}, level=${isDev ? "debug" : "info"})`,
    undefined,
    "main",
  );
}
