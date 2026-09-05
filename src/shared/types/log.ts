/** 日志级别（renderer/main 共用） */
export type LogLevel = "debug" | "info" | "warn" | "error";

/** logger 缓冲区条目（log:getBuffer 返回） */
export interface LogEntry {
  level: LogLevel;
  message: string;
  timestamp: number;
  source?: string;
  traceId?: string;
  data?: unknown;
}

/** renderer → main 的 log:write 载荷 */
export interface LogWriteEntry {
  level: LogLevel;
  message: string;
  source?: string;
  data?: unknown;
  traceId?: string;
}
