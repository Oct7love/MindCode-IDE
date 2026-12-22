/**
 * 把 Git 状态换算成文件树上的标记：文件显示一个字母，含有改动的文件夹显示一个圆点。
 * 路径一律用正斜杠的绝对路径做键，Windows 的反斜杠路径也能对上。
 */
import type { GitFileStatus } from "@shared/types/ipc";

export type GitLetter = "M" | "A" | "U" | "D" | "R" | "C";
export type GitTone = "modified" | "added" | "deleted" | "conflict";

export interface GitDecoration {
  letter: GitLetter;
  tone: GitTone;
  /** 悬停提示 */
  title: string;
}

export interface GitDecorations {
  files: Map<string, GitDecoration>;
  /** 含有改动的各级文件夹（不含工作区根） */
  folders: Set<string>;
}

export const NO_DECORATIONS: GitDecorations = { files: new Map(), folders: new Set() };

const MODIFIED: GitDecoration = { letter: "M", tone: "modified", title: "已修改" };

const BY_STATUS: Record<string, GitDecoration> = {
  modified: MODIFIED,
  added: { letter: "A", tone: "added", title: "新增" },
  untracked: { letter: "U", tone: "added", title: "未跟踪" },
  deleted: { letter: "D", tone: "deleted", title: "已删除" },
  renamed: { letter: "R", tone: "modified", title: "已重命名" },
  conflicted: { letter: "C", tone: "conflict", title: "有冲突" },
};

export function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "");
}

/** git status 输出里的路径：重命名取箭头后的新路径，带引号的去掉引号 */
function relativePath(raw: string): string {
  const target = raw.includes(" -> ") ? raw.slice(raw.lastIndexOf(" -> ") + 4) : raw;
  return target.replace(/^"(.*)"$/, "$1");
}

export function buildGitDecorations(files: GitFileStatus[], workspaceRoot: string): GitDecorations {
  if (files.length === 0) return NO_DECORATIONS;
  const root = normalizePath(workspaceRoot);
  const result: GitDecorations = { files: new Map(), folders: new Set() };

  for (const file of files) {
    const relative = normalizePath(relativePath(file.path));
    result.files.set(`${root}/${relative}`, BY_STATUS[file.status] ?? MODIFIED);

    const segments = relative.split("/");
    for (let depth = 1; depth < segments.length; depth++) {
      result.folders.add(`${root}/${segments.slice(0, depth).join("/")}`);
    }
  }
  return result;
}
