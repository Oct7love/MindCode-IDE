/**
 * 解析 `git status --porcelain` 的输出。
 *
 * 每行是两位状态码、一个空格、路径。要点：
 * - 第一位是暂存区的状态，可能是空格——不能对整段输出做 trim()，否则第一行的路径会少一个字符。
 * - 路径永远相对仓库根，而不是相对执行命令的目录。工作区是仓库子目录时，要用
 *   `git rev-parse --show-prefix` 的结果换算成相对工作区的路径。
 * - 含特殊字符的路径会被加上引号并做 C 风格转义（非 ASCII 字符在 core.quotePath 开启时写成八进制字节）。
 * - 重命名写成 `旧路径 -> 新路径`。
 */
import type { GitFileStatus } from "../../shared/types/ipc";

type GitState = GitFileStatus["status"];

function stateOf(code: string): GitState {
  if (code.includes("?")) return "untracked";
  // 合并冲突：任一栏是 U，或两边都新增 / 都删除
  if (code.includes("U") || code === "AA" || code === "DD") return "conflicted";
  if (code.includes("R")) return "renamed";
  if (code.includes("A")) return "added";
  if (code.includes("D")) return "deleted";
  return "modified";
}

const SIMPLE_ESCAPES: Record<string, number> = {
  a: 7,
  b: 8,
  t: 9,
  n: 10,
  v: 11,
  f: 12,
  r: 13,
  '"': 34,
  "\\": 92,
};

/** 把 git 加了引号的路径还原成真实路径；没有引号的原样返回 */
export function unquoteGitPath(raw: string): string {
  if (raw.length < 2 || !raw.startsWith('"') || !raw.endsWith('"')) return raw;
  const body = raw.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== "\\") {
      bytes.push(...Buffer.from(ch, "utf8"));
      continue;
    }
    const next = body[i + 1];
    const octal = /^[0-7]{1,3}/.exec(body.slice(i + 1));
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      i += octal[0].length;
    } else if (next !== undefined && next in SIMPLE_ESCAPES) {
      bytes.push(SIMPLE_ESCAPES[next]);
      i += 1;
    } else {
      bytes.push(92);
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

/** 把 `旧 -> 新` 拆开。路径带引号时，引号里的 " -> " 不算分隔符 */
function splitRename(rest: string): [string, string] | null {
  const SEPARATOR = " -> ";
  let inQuotes = false;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "\\" && inQuotes) i++;
    else if (rest[i] === '"') inQuotes = !inQuotes;
    else if (!inQuotes && rest.startsWith(SEPARATOR, i)) {
      return [rest.slice(0, i), rest.slice(i + SEPARATOR.length)];
    }
  }
  return null;
}

/**
 * @param prefix 工作区相对仓库根的路径（`git rev-parse --show-prefix` 的输出，形如 "packages/app/"，
 *               工作区就是仓库根时为空）。给了之后只保留工作区之内的改动，路径换算成相对工作区。
 */
export function parseGitStatus(stdout: string, prefix = ""): GitFileStatus[] {
  const files: GitFileStatus[] = [];
  for (const line of stdout.split("\n")) {
    if (line.trim().length === 0) continue;
    const code = line.substring(0, 2);
    const status = stateOf(code);
    const rest = line.substring(3);

    const renamed = status === "renamed" ? splitRename(rest) : null;
    const fullPath = unquoteGitPath(renamed ? renamed[1] : rest);
    if (prefix && !fullPath.startsWith(prefix)) continue;

    const file: GitFileStatus = {
      path: prefix ? fullPath.slice(prefix.length) : fullPath,
      status,
      staged: code[0] !== " " && code[0] !== "?",
    };
    // AM / MM 等同时有两份差异；放弃只应还原工作树，保留暂存版本。
    if (file.staged && status !== "conflicted" && code[1] !== " ") {
      file.status = stateOf(code[0]);
      file.unstagedStatus = stateOf(code[1]);
    }
    if (renamed) {
      // 旧路径在工作区里就同样换算；从工作区外移进来的保留相对仓库根的写法
      const original = unquoteGitPath(renamed[0]);
      file.originalPath =
        prefix && original.startsWith(prefix) ? original.slice(prefix.length) : original;
    }
    files.push(file);
  }
  return files;
}
