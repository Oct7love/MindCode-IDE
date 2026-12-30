import type { Writable } from "node:stream";

// 启动器退出后，控制台写入可能异步触发 error，日志 Transport 的 try/catch 捕获不到。
// 只处理断开的输出管道，不能再向同一管道记录错误，文件日志仍正常写入。
export function guardConsolePipe(stream: Writable): void {
  // 在已有的 once 监听器自行移除之前判断错误是否有人处理。
  stream.prependListener("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") return;
    // 保留其他错误原有的处理方式，没有其他监听器时仍抛出。
    if (stream.listenerCount("error") === 1) throw error;
  });
}
