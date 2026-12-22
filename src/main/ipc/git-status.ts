/**
 * 解析 `git status --porcelain` 的输出。
 *
 * 每行是两位状态码、一个空格、路径。第一位是暂存区的状态，可能是空格——
 * 所以不能对整段输出做 trim()，否则第一行的前导空格被吃掉，路径会少一个字符。
 */
import type { GitFileStatus } from "../../shared/types/ipc";

type GitState = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflicted";

function stateOf(code: string): GitState {
  if (code.includes("?")) return "untracked";
  if (code.includes("U")) return "conflicted";
  if (code.includes("A")) return "added";
  if (code.includes("D")) return "deleted";
  if (code.includes("R")) return "renamed";
  return "modified";
}

export function parseGitStatus(stdout: string): GitFileStatus[] {
  return stdout
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => {
      const code = line.substring(0, 2);
      return {
        path: line.substring(3),
        status: stateOf(code),
        staged: code[0] !== " " && code[0] !== "?",
      };
    });
}
