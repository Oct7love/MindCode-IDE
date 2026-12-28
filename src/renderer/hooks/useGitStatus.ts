/**
 * useGitStatus - 当前工作区的 Git 摘要（分支、改动文件）。
 * 在 App 里调用一次，状态栏、ActivityBar 角标共用同一份数据，避免各自轮询。
 */
import { useEffect, useState } from "react";
import type { GitFileStatus } from "@shared/types/ipc";

export interface GitSummary {
  isRepo: boolean;
  branch: string;
  staged: number;
  unstaged: number;
  /** 有改动的文件总数 */
  changed: number;
  files: GitFileStatus[];
}

export const NO_GIT: GitSummary = {
  isRepo: false,
  branch: "",
  staged: 0,
  unstaged: 0,
  changed: 0,
  files: [],
};

const REFRESH_INTERVAL_MS = 5000;
export const REFRESH_EVENT = "mindcode:git-refresh";

/** 文件保存、文件树刷新等操作之后调用，让 Git 状态立即更新而不是等下一次轮询 */
export function requestGitRefresh(): void {
  window.dispatchEvent(new Event(REFRESH_EVENT));
}

export function summarizeGit(branch: string, files: GitFileStatus[]): GitSummary {
  const staged = files.filter((file) => file.staged).length;
  return {
    isRepo: true,
    branch,
    staged,
    unstaged: files.filter((file) => !file.staged || file.unstagedStatus).length,
    changed: files.length,
    files,
  };
}

function sameSummary(a: GitSummary, b: GitSummary): boolean {
  return (
    a.isRepo === b.isRepo &&
    a.branch === b.branch &&
    a.files.length === b.files.length &&
    a.files.every((file, i) => {
      const other = b.files[i];
      return (
        file.path === other.path &&
        file.status === other.status &&
        file.staged === other.staged &&
        file.unstagedStatus === other.unstagedStatus
      );
    })
  );
}

export function useGitStatus(workspaceRoot: string | null): GitSummary {
  const [summary, setSummary] = useState<GitSummary>(NO_GIT);

  useEffect(() => {
    if (!workspaceRoot) {
      setSummary(NO_GIT);
      return;
    }
    let cancelled = false;
    // 内容没变就保留原对象，避免每 5 秒让使用方重新渲染
    const apply = (next: GitSummary): void => {
      if (!cancelled) setSummary((prev) => (sameSummary(prev, next) ? prev : next));
    };
    const refresh = async (): Promise<void> => {
      try {
        const repo = await window.mindcode?.git?.isRepo(workspaceRoot);
        if (!repo?.success || !repo.data) {
          apply(NO_GIT);
          return;
        }
        const [branch, status] = await Promise.all([
          window.mindcode.git.currentBranch(workspaceRoot),
          window.mindcode.git.status(workspaceRoot),
        ]);
        // 接口用 { success: false } 表示失败而不是抛错；读不到状态时不能当成“没有改动”
        if (!status?.success) {
          console.warn("[useGitStatus] 读取 Git 状态失败:", status?.error);
          apply(NO_GIT);
          return;
        }
        apply(summarizeGit((branch?.success && branch.data) || "HEAD", status.data ?? []));
      } catch (err) {
        console.warn("[useGitStatus] 读取 Git 状态失败:", err instanceof Error ? err.message : err);
        apply(NO_GIT);
      }
    };

    const refreshNow = (): void => void refresh();
    refreshNow();
    const timer = setInterval(refreshNow, REFRESH_INTERVAL_MS);
    window.addEventListener(REFRESH_EVENT, refreshNow);
    window.addEventListener("focus", refreshNow);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener(REFRESH_EVENT, refreshNow);
      window.removeEventListener("focus", refreshNow);
    };
  }, [workspaceRoot]);

  return summary;
}
