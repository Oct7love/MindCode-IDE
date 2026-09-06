/**
 * fileWatcher.getFileMtime 必须从 fs:stat 的 IPCResult 包装层内部（data.mtime，ISO 字符串）读取
 * 并解析为毫秒数；直接读包装层的 mtime 恒为 undefined → null，外部修改检测永远失效（P2-29）。
 * getFileMtime 是私有方法，经公开的 checkExternalChange 观察其结果。
 */
import { describe, expect, it, vi } from "vitest";
import { fileWatcher } from "../../../renderer/services/fileWatcher";

const ISO = "2026-09-07T01:02:03.000Z";

function statOk(mtime: string): void {
  vi.mocked(window.mindcode.fs.stat).mockResolvedValueOnce({
    success: true,
    data: { isFile: true, isDirectory: false, size: 1, mtime },
  });
}

describe("fileWatcher 外部修改检测（fs:stat data.mtime）", () => {
  it("磁盘 mtime 与已知值不同 → 判定为外部修改", async () => {
    statOk(ISO);
    expect(await fileWatcher.checkExternalChange("/a.ts", Date.parse(ISO) - 1000)).toBe(true);
  });

  it("磁盘 mtime 与已知值一致 → 不判定为外部修改（解析结果必须是可比较的毫秒数，不能是 NaN）", async () => {
    statOk(ISO);
    expect(await fileWatcher.checkExternalChange("/a.ts", Date.parse(ISO))).toBe(false);
  });

  it("stat 失败（无 data）→ mtime 为 null，不判定为外部修改", async () => {
    vi.mocked(window.mindcode.fs.stat).mockResolvedValueOnce({ success: false, error: "ENOENT" });
    expect(await fileWatcher.checkExternalChange("/a.ts", 123)).toBe(false);
  });
});
