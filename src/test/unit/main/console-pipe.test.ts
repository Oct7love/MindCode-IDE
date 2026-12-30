import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { guardConsolePipe } from "../../../main/console-pipe";

describe("主进程控制台管道", () => {
  it("启动器断开后，异步写入错误和退出时的重复 EPIPE 都不会冒泡", async () => {
    const broken = Object.assign(new Error("write EPIPE"), { code: "EPIPE" });
    const stream = new Writable({
      write(_chunk, _encoding, done) {
        setImmediate(() => done(broken));
      },
    });
    guardConsolePipe(stream);
    const closed = new Promise<void>((resolve) => stream.once("close", resolve));
    stream.write("warning");
    await closed;
    expect(stream.errored).toBe(broken);
    expect(() => stream.emit("error", broken)).not.toThrow();
  });

  it("其他错误仍交给原有监听器，无人处理时抛出", () => {
    const stream = new Writable();
    const failure = Object.assign(new Error("write EIO"), { code: "EIO" });
    const handler = vi.fn();
    stream.once("error", handler);
    guardConsolePipe(stream);
    stream.emit("error", failure);
    expect(handler).toHaveBeenCalledWith(failure);
    expect(() => stream.emit("error", failure)).toThrow(failure);
  });
});
