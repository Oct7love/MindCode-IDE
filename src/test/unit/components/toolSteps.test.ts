/** 工具步骤：分段与汇总 */
import { describe, expect, it } from "vitest";
import type { ToolCallStatus } from "../../../renderer/stores";
import { summarizeSteps, toSegments } from "../../../renderer/components/AIPanel/toolSteps";

let id = 0;
const call = (
  name: string,
  args: Record<string, unknown> = {},
  status: ToolCallStatus["status"] = "success",
): ToolCallStatus => ({ id: `c${id++}`, name, args, status });
const read = (path: string): ToolCallStatus => call("workspace_readFile", { path });
const search = (query: string): ToolCallStatus => call("workspace_search", { query });

describe("toSegments", () => {
  it("相邻的读取、搜索、命令归成一段；写文件单独成段，把前后隔开", () => {
    const write = call("workspace_writeFile", { path: "a.ts", content: "x" });
    const steps = [read("a.ts"), read("b.ts"), call("terminal_execute", { command: "ls" })];
    const after = search("x");
    expect(toSegments([...steps, write, after])).toEqual([
      { kind: "steps", calls: steps },
      { kind: "write", call: write },
      { kind: "steps", calls: [after] },
    ]);
    expect(toSegments([])).toEqual([]);
  });
});

describe("summarizeSteps", () => {
  it("写明几步，列出前两件不同的事，还有别的就加“等”", () => {
    const calls = [read("src/store/tasks.ts"), read("src/store/tasks.ts"), search("listTasks")];
    expect(summarizeSteps(calls).text).toBe("已执行 3 步 · 读取 tasks.ts、搜索 listTasks");
    expect(summarizeSteps([...calls, read("README.md")]).text).toBe(
      "已执行 4 步 · 读取 tasks.ts、搜索 listTasks 等",
    );
  });

  it("只数已经结束的步骤，并给出失败的步数", () => {
    const calls = [
      read("a.ts"),
      call("terminal_execute", { command: "npm test" }, "failed"),
      call("workspace_readFile", { path: "b.ts" }, "running"),
    ];
    expect(summarizeSteps(calls)).toEqual({
      text: "已执行 2 步 · 读取 a.ts、运行 npm test 等",
      failed: 1,
      declined: [],
    });
  });

  it("用户拒绝或停止的步骤没有执行过：不算进步数，也不算失败，单独写明", () => {
    const not = (error: string, command: string): ToolCallStatus => ({
      ...call("terminal_execute", { command }, "failed"),
      error,
    });
    expect(summarizeSteps([read("c.ts"), not("用户取消", "rm x"), not("已停止", "ls")])).toEqual({
      text: "已执行 1 步 · 读取 c.ts",
      failed: 0,
      declined: ["1 步已拒绝", "1 步已停止"],
    });
    expect(summarizeSteps([not("用户取消", "rm x"), not("用户取消", "rm y")])).toEqual({
      text: "没有执行 · 运行 rm x、运行 rm y",
      failed: 0,
      declined: ["2 步已拒绝"],
    });
  });

  it("很长的命令截断，Windows 路径也只取文件名，没有参数的工具只写名称", () => {
    const long = "npm run build -- --mode production --sourcemap";
    expect(summarizeSteps([call("terminal_execute", { command: long })]).text).toBe(
      "已执行 1 步 · 运行 npm run build -- --mode…",
    );
    expect(summarizeSteps([read("src\\utils\\date.ts")]).text).toBe("已执行 1 步 · 读取 date.ts");
    expect(summarizeSteps([call("git_status")]).text).toBe("已执行 1 步 · Git 状态");
  });
});
