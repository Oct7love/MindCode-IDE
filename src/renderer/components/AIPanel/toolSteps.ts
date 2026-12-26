/**
 * 一条回复里的工具调用：分成几段，以及收起时那一行写什么。
 */
import type { ToolCallStatus } from "../../stores";
import { toolVerb } from "./aiIcons";

/** 执行前要用户确认的工具 */
export const CONFIRMED_TOOLS = ["workspace_writeFile", "terminal_execute"];

/** 用户拒绝时记在调用上的原因（也会原样告诉模型） */
export const REJECTED = "用户取消";
/** 停止生成时，还没执行的调用记这个原因 */
export const STOPPED = "已停止";

/** 没有执行是用户的决定，不是出错：返回显示用的说法；真的出错返回 null */
export function declinedLabel(call: Pick<ToolCallStatus, "status" | "error">): string | null {
  if (call.status !== "failed") return null;
  if (call.error === REJECTED) return "已拒绝";
  return call.error === STOPPED ? STOPPED : null;
}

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

interface StepSummary {
  text: string;
  /** 出错的步数 */
  failed: number;
  /** 用户没让执行的，例如“1 步已拒绝”；没有就是空的 */
  declined: string[];
}

export function summarizeSteps(calls: ToolCallStatus[]): StepSummary {
  const allowed = calls.filter((c) => !declinedLabel(c));
  const finished = allowed.filter((c) => c.status === "success" || c.status === "failed");
  const actions = [...new Set((allowed.length > 0 ? allowed : calls).map(describe))];
  const listed = `${actions.slice(0, 2).join("、")}${actions.length > 2 ? " 等" : ""}`;
  const labels = calls.map(declinedLabel).filter((label) => label !== null);
  return {
    text: `${allowed.length > 0 ? `已执行 ${finished.length} 步` : "没有执行"} · ${listed}`,
    failed: allowed.filter((c) => c.status === "failed").length,
    declined: [...new Set(labels)].map(
      (label) => `${labels.filter((l) => l === label).length} 步${label}`,
    ),
  };
}
