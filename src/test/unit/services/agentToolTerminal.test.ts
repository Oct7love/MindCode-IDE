/** Agent 执行命令的目录：确认卡片上写的是哪里，就必须在哪里执行 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentToolService } from "../../../renderer/services/agentToolService";

const execute = vi.fn(async () => ({ success: true, data: { stdout: "", stderr: "" } }));
const exists = vi.fn();

const run = (args: Record<string, unknown>): ReturnType<typeof agentToolService.execute> =>
  agentToolService.execute("terminal_execute", args);

beforeEach(() => {
  execute.mockClear();
  exists.mockReset().mockResolvedValue({ success: true, data: true });
  vi.stubGlobal("mindcode", { terminal: { execute }, fs: { exists } });
  agentToolService.setContext({ workspaceRoot: "/ws/app", getActiveFile: () => null });
});
afterEach(() => vi.unstubAllGlobals());

describe("terminal_execute 的工作目录", () => {
  it("没指定时在工作区根执行", async () => {
    await run({ command: "npm test" });
    expect(execute).toHaveBeenCalledWith("npm test", "/ws/app");
  });

  it("指定了就按工作区根解析，存在才执行", async () => {
    await run({ command: "npm test", cwd: "packages/core" });
    expect(exists).toHaveBeenCalledWith("/ws/app/packages/core");
    expect(execute).toHaveBeenCalledWith("npm test", "/ws/app/packages/core");
  });

  it("目录不存在、或者真实位置在工作区外时不执行：主进程找不到目录会换到别处去跑", async () => {
    exists.mockResolvedValue({ success: true, data: false });
    const missing = await run({ command: "rm -r build", cwd: "packages/nope" });
    expect(missing).toMatchObject({ success: false });
    expect(missing.error).toContain("packages/nope");
    exists.mockResolvedValue({ success: false, error: "Access denied" });
    expect((await run({ command: "ls", cwd: "/etc" })).success).toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });
});
