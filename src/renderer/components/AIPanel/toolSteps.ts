/**
 * 一条回复里的工具调用：分成几段，以及收起时那一行写什么。
 */
import type { ToolCallStatus } from "../../stores";
import { toolVerb } from "./aiIcons";

/** 写文件的结果要看差异，单独成段；其余相邻的调用是一段过程，可以整段收起 */
export type Segment =
  | { kind: "steps"; calls: ToolCallStatus[] }
  | { kind: "write"; call: ToolCallStatus };

const TARGET_LENGTH = 24;

export function toSegments(calls: ToolCallStatus[]): Segment[] {
  const segments: Segment[] = [];
  for (const call of calls) {
    const last = segments[segments.length - 1];
    if (call.name === "workspace_writeFile") segments.push({ kind: "write", call });
    else if (last?.kind === "steps") last.calls.push(call);
    else segments.push({ kind: "steps", calls: [call] });
  }
  return segments;
}

/** 这一步做了什么，例如“读取 tasks.ts”“搜索 listTasks” */
function describe(call: ToolCallStatus): string {
  const arg = (name: string): string => {
    const value = call.args[name];
    return typeof value === "string" ? value.trim() : "";
  };
  const file = arg("path").split(/[/\\]/).filter(Boolean).pop();
  const target = file || arg("query") || arg("command");
  const short =
    target.length > TARGET_LENGTH ? `${target.slice(0, TARGET_LENGTH).trimEnd()}…` : target;
  return short ? `${toolVerb(call.name)} ${short}` : toolVerb(call.name);
}

export function summarizeSteps(calls: ToolCallStatus[]): { text: string; failed: number } {
  const finished = calls.filter((c) => c.status === "success" || c.status === "failed");
  const actions = [...new Set(calls.map(describe))];
  const listed = actions.slice(0, 2).join("、");
  return {
    text: `已执行 ${finished.length} 步 · ${listed}${actions.length > 2 ? " 等" : ""}`,
    failed: calls.filter((c) => c.status === "failed").length,
  };
}
