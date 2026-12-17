/**
 * 退出可以被取消：有未保存的更改时，用户在确认框里点“取消”，应用继续运行。
 * before-quit 在确认之前就触发，所以日志文件只能在 will-quit（真正退出）时关闭，
 * 否则这次会话剩下的日志会被全部丢弃。
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const userData = mkdtempSync(join(tmpdir(), "mindcode-log-quit-"));
  return { app: Object.assign(new EventEmitter(), { getPath: () => userData }) };
});
vi.mock("../../../main/ipc/_typed", () => ({ typedHandle: vi.fn(), typedOn: vi.fn() }));

import { app } from "electron";
import { logger } from "../../../core/logger";
import { initLogging } from "../../../main/log-setup";

const userData = app.getPath("userData");
const logFile = path.join(userData, "logs", "mindcode.log");

function logText(): string {
  return fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
}

describe("主进程日志与退出", () => {
  afterAll(() => {
    fs.rmSync(userData, { recursive: true, force: true });
  });

  it("日志只在真正退出时关闭：取消的退出不影响之后的写入", async () => {
    initLogging(false);

    app.emit("before-quit"); // 用户按了退出，随后在确认框里点了“取消”
    logger.info("取消退出后的日志", undefined, "test");
    await vi.waitFor(() => expect(logText()).toContain("取消退出后的日志"), { timeout: 3000 });

    app.emit("will-quit"); // 真正退出
    await vi.waitFor(() => expect(logText()).toContain("应用退出"), { timeout: 3000 });
  });
});
