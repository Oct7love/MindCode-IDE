/**
 * 源代码管理面板（侧栏）：分支、提交区、暂存与未暂存的文件、本地审查结果。
 */
import React, { useState, useEffect } from "react";
import {
  reviewStagedFiles,
  fixIssue,
  type ReviewResult,
  type ReviewIssue,
} from "../services/codeReviewService";
import { getRawErrorMessage } from "../../shared/utils/errors";
import { useAskTarget } from "../stores/useProviderStore";
import { refreshAfterDiscard } from "../services/externalFileGuard";
import { useEditorSettings } from "../stores/useEditorSettings";
import { REFRESH_EVENT, requestGitRefresh } from "../hooks/useGitStatus";
import { decorationForStatus } from "./fileTree/gitDecorations";
import { McIcons } from "./McIcons";
import "./GitPanel.css";

interface GitFile {
  path: string;
  status: "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflicted";
  staged: boolean;
}

interface GitPanelProps {
  workspacePath: string | null;
}

interface OpResult {
  success: boolean;
  error?: string;
}

function splitName(path: string): { name: string; dir: string } {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const cut = normalized.lastIndexOf("/");
  return { name: normalized.slice(cut + 1), dir: cut > 0 ? normalized.slice(0, cut) : "" };
}

/** 状态字母：与文件树上的标记同一套字母和色调 */
const StatusLetter: React.FC<{ status: string }> = ({ status }) => {
  const decoration = decorationForStatus(status);
  return (
    <span className="git-status" data-tone={decoration.tone} title={decoration.title}>
      {decoration.letter}
    </span>
  );
};

const SEVERITY_ICON = {
  error: McIcons.ErrorCircle,
  warning: McIcons.Warning,
  info: McIcons.Info,
} as const;

const CATEGORY_LABEL: Record<string, string> = {
  security: "安全",
  performance: "性能",
  style: "风格",
  bug: "缺陷",
  "best-practice": "规范",
};

// 本地审查问题项
const ReviewIssueItem: React.FC<{ issue: ReviewIssue; onFix: () => void }> = ({ issue, onFix }) => {
  const Icon = SEVERITY_ICON[issue.severity] ?? McIcons.Info;
  return (
    <div className="git-issue" title={`${issue.filePath}:${issue.line}\n${issue.description}`}>
      <div className="git-issue-head">
        <span className="git-issue-severity" data-severity={issue.severity}>
          <Icon size={14} />
        </span>
        <span className="git-issue-title">{issue.title}</span>
        <span className="git-issue-category">
          {CATEGORY_LABEL[issue.category] || issue.category}
        </span>
        {issue.fixable && (
          <button type="button" className="mc-button git-issue-fix" onClick={onFix}>
            修复
          </button>
        )}
      </div>
      <div className="git-issue-where">
        <span>
          {splitName(issue.filePath).name}:{issue.line}
        </span>
        {issue.code && <code>{issue.code.slice(0, 60)}</code>}
      </div>
    </div>
  );
};

interface FileRowProps {
  file: GitFile;
  children: React.ReactNode;
}

const FileRow: React.FC<FileRowProps> = ({ file, children }) => {
  const { name, dir } = splitName(file.path);
  return (
    <div className="git-file-item" title={file.path}>
      <span className="git-file-name">{name}</span>
      {dir && <span className="git-file-dir">{dir}</span>}
      <span className="git-file-actions">{children}</span>
      <StatusLetter status={file.status} />
    </div>
  );
};

export const GitPanel: React.FC<GitPanelProps> = ({ workspacePath }) => {
  const [isRepo, setIsRepo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [branch, setBranch] = useState("");
  const [stagedFiles, setStagedFiles] = useState<GitFile[]>([]);
  const [changedFiles, setChangedFiles] = useState<GitFile[]>([]);
  const [commitMessage, setCommitMessage] = useState("");
  const [committing, setCommitting] = useState(false);
  /** 最近一次操作失败的说明；下一次操作开始时清掉 */
  const [opError, setOpError] = useState<string | null>(null);

  // 本地代码审查状态
  const [reviewing, setReviewing] = useState(false);
  const [reviewResult, setReviewResult] = useState<ReviewResult | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [showReview, setShowReview] = useState(false);
  const [generatingMessage, setGeneratingMessage] = useState(false);

  // 和文件树、状态栏订阅同一个保存通知。只接受当前工作区最后一次刷新的结果。
  useEffect(() => {
    let refreshId = 0;
    const refreshStatus = async (silent = false): Promise<void> => {
      const id = ++refreshId;
      if (!workspacePath || !window.mindcode?.git) {
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);
      try {
        // 检查是否是 Git 仓库
        const repoResult = await window.mindcode.git.isRepo(workspacePath);
        if (id !== refreshId) return;
        if (!repoResult.success || !repoResult.data) {
          setIsRepo(false);
          setLoading(false);
          return;
        }
        setIsRepo(true);

        // 获取当前分支
        const branchResult = await window.mindcode.git.currentBranch(workspacePath);
        if (id !== refreshId) return;
        if (branchResult.success && branchResult.data) {
          setBranch(branchResult.data);
        }

        // 获取文件状态
        const statusResult = await window.mindcode.git.status(workspacePath);
        if (id !== refreshId) return;
        if (statusResult.success && statusResult.data) {
          const staged = statusResult.data.filter((f) => f.staged);
          const unstaged = statusResult.data
            .filter((f) => !f.staged || f.unstagedStatus)
            .map((f) => (f.unstagedStatus ? { ...f, status: f.unstagedStatus, staged: false } : f));
          setStagedFiles(staged as GitFile[]);
          setChangedFiles(unstaged as GitFile[]);
        }
      } catch (err) {
        if (id !== refreshId) return;
        console.error("[GitPanel] Git status error:", err);
        setIsRepo(false);
      }
      setLoading(false);
    };

    void refreshStatus();
    const refresh = (): void => {
      void refreshStatus(true);
    };
    window.addEventListener(REFRESH_EVENT, refresh);
    return () => {
      ++refreshId;
      window.removeEventListener(REFRESH_EVENT, refresh);
    };
  }, [workspacePath]);

  /** 执行一次会改变仓库状态的操作：失败时显示原因；之后刷新本面板，并通知文件树与状态栏 */
  const runOp = async (label: string, op: () => Promise<OpResult | undefined>): Promise<void> => {
    setOpError(null);
    try {
      const result = await op();
      if (result && !result.success) setOpError(`${label}失败：${result.error || "未知错误"}`);
    } catch (err: unknown) {
      setOpError(`${label}失败：${getRawErrorMessage(err) || "未知错误"}`);
    }
    requestGitRefresh();
  };

  // 暂存文件
  const stageFile = async (filePath: string) => {
    const git = window.mindcode?.git;
    if (!workspacePath || !git) return;
    await runOp("暂存", () => git.stage(workspacePath, [filePath]));
  };

  // 暂存所有
  const stageAll = async () => {
    const git = window.mindcode?.git;
    if (!workspacePath || !git) return;
    const paths = changedFiles.map((f) => f.path);
    if (paths.length > 0) await runOp("暂存", () => git.stage(workspacePath, paths));
  };

  // 取消暂存
  const unstageFile = async (filePath: string) => {
    const git = window.mindcode?.git;
    if (!workspacePath || !git) return;
    await runOp("取消暂存", () => git.unstage(workspacePath, [filePath]));
  };

  // 取消暂存所有
  const unstageAll = async () => {
    const git = window.mindcode?.git;
    if (!workspacePath || !git) return;
    const paths = stagedFiles.map((f) => f.path);
    if (paths.length > 0) await runOp("取消暂存", () => git.unstage(workspacePath, paths));
  };

  // 放弃修改
  const discardFile = async (filePath: string) => {
    const git = window.mindcode?.git;
    if (!workspacePath || !git) return;
    // 使用原生 confirm（Electron 环境中可用）
    const confirmed = window.confirm(
      `确定要放弃对 ${splitName(filePath).name} 的修改吗？此操作不可撤销。`,
    );
    if (confirmed)
      await runOp("放弃更改", async () => {
        const result = await git.discard(workspacePath, filePath);
        if (result.success) {
          try {
            await refreshAfterDiscard(workspacePath, filePath);
          } catch (error) {
            setOpError("已放弃磁盘更改，但标签刷新失败：" + getRawErrorMessage(error));
          }
        }
        return result;
      });
  };

  // 提交
  const commit = async () => {
    if (!workspacePath || !window.mindcode?.git || !commitMessage.trim()) return;
    if (stagedFiles.length === 0 || committing || reviewing) return;
    setCommitting(true);
    setOpError(null);
    try {
      if (useEditorSettings.getState()["review.autoReview"]) {
        const review = await runReview();
        if (!review || !review.summary.totalFiles) {
          return;
        }
        if (
          review.issues.length &&
          !window.confirm("暂存的代码中发现 " + review.issues.length + " 个问题。仍要提交吗？")
        ) {
          return;
        }
      }
      const result = await window.mindcode.git.commit(workspacePath, commitMessage.trim());
      if (result.success) {
        setCommitMessage("");
        requestGitRefresh();
      } else {
        console.error("[Git] Commit failed:", result.error);
        window.mindcode?.dialog?.showMessageBox?.({
          type: "error",
          title: "提交失败",
          message: `Git 提交失败: ${result.error || "未知错误"}`,
        });
      }
    } catch (err: unknown) {
      console.error("[Git] Commit error:", err);
      window.mindcode?.dialog?.showMessageBox?.({
        type: "error",
        title: "提交失败",
        message: `Git 提交失败: ${getRawErrorMessage(err) || "未知错误"}`,
      });
    } finally {
      setCommitting(false);
    }
  };

  // 本地代码审查
  const runReview = async (): Promise<ReviewResult | undefined> => {
    if (!workspacePath || stagedFiles.length === 0) return;
    setReviewing(true);
    setShowReview(true);
    setReviewError(null);
    try {
      const result = await reviewStagedFiles(workspacePath);
      setReviewResult(result);
      return result;
    } catch (err: unknown) {
      console.error("[Review] 审查失败:", err);
      // 审查没跑成不等于没有问题：不显示“没有发现问题”
      setReviewResult(null);
      setReviewError(getRawErrorMessage(err) || "未知错误");
    } finally {
      setReviewing(false);
    }
  };

  const ask = useAskTarget();
  const generateCommitMessage = async () => {
    if (!workspacePath || stagedFiles.length === 0 || !window.mindcode?.ai?.chat) return;
    if (!ask) return setOpError("请先在 Ask 模式选择模型和供应商");
    setGeneratingMessage(true);
    setOpError(null);
    try {
      // 收集所有暂存文件的 diff
      const diffs: string[] = [];
      for (const file of stagedFiles.slice(0, 8)) {
        // 最多 8 个文件
        if (file.status === "deleted") {
          diffs.push(`--- ${file.path} (deleted)`);
          continue;
        }
        const diffResult = await window.mindcode?.git?.diff?.(workspacePath, file.path, true);
        if (diffResult?.success && diffResult.data) {
          const d = typeof diffResult.data === "string" ? diffResult.data : "";
          diffs.push(`--- ${file.path} ---\n${d.slice(0, 800)}`);
        }
      }

      const diffSummary = diffs.join("\n\n");
      const prompt = `根据以下 Git diff，生成一条简洁的提交信息（中文或英文均可，取决于代码内容语言）。
格式要求：一行标题（50字以内），不需要正文。直接返回提交信息文本，不要任何解释。

修改的文件: ${stagedFiles.map((f) => f.path).join(", ")}

Diff:
${diffSummary.slice(0, 3000)}`;

      const result = await window.mindcode.ai.chat(ask.id, [{ role: "user", content: prompt }]);
      if (result?.success && result.data) {
        const msg = result.data
          .trim()
          .replace(/^["']|["']$/g, "")
          .replace(/^提交信息[:：]\s*/i, "");
        setCommitMessage(msg);
      } else {
        // 已经输入的说明原样保留
        setOpError(`生成提交说明失败：${result?.error || "未知错误"}`);
      }
    } catch (e: unknown) {
      console.warn("[Git] AI 生成提交信息失败:", e);
      setOpError(`生成提交说明失败：${getRawErrorMessage(e) || "未知错误"}`);
    }
    setGeneratingMessage(false);
  };

  // 一键修复
  const handleFix = async (issue: ReviewIssue) => {
    if (!workspacePath) return;
    const result = await fixIssue(workspacePath, issue);
    if (result.success) {
      // 刷新审查结果
      setReviewResult((prev) =>
        prev
          ? {
              ...prev,
              issues: prev.issues.filter((i) => i.id !== issue.id),
              summary: {
                ...prev.summary,
                totalIssues: prev.summary.totalIssues - 1,
                errors: prev.summary.errors - (issue.severity === "error" ? 1 : 0),
                warnings: prev.summary.warnings - (issue.severity === "warning" ? 1 : 0),
                infos: prev.summary.infos - (issue.severity === "info" ? 1 : 0),
              },
            }
          : null,
      );
      requestGitRefresh();
    }
  };

  if (loading) {
    return (
      <div className="git-panel">
        <div className="git-empty">正在读取仓库状态…</div>
      </div>
    );
  }

  if (!workspacePath) {
    return (
      <div className="git-panel">
        <div className="git-empty">先打开一个文件夹</div>
      </div>
    );
  }

  if (!isRepo) {
    return (
      <div className="git-panel">
        <div className="git-empty">
          <p>当前文件夹不是 Git 仓库</p>
          <button
            type="button"
            className="mc-button"
            onClick={async () => {
              if (window.mindcode?.terminal) {
                await window.mindcode.terminal.execute("git init", workspacePath);
                requestGitRefresh();
              }
            }}
          >
            初始化仓库
          </button>
        </div>
      </div>
    );
  }

  const totalChanges = stagedFiles.length + changedFiles.length;
  const nothingStaged = stagedFiles.length === 0;
  const summary = reviewResult?.summary;

  return (
    <div className="git-panel">
      {/* 分支信息 */}
      <div className="git-branch">
        <McIcons.GitBranch size={14} />
        <span className="git-branch-name" title={branch || "main"}>
          {branch || "main"}
        </span>
        <button
          type="button"
          className="mc-icon-button"
          aria-label="刷新"
          title="刷新"
          onClick={() => {
            requestGitRefresh();
          }}
        >
          <McIcons.Refresh size={14} />
        </button>
      </div>

      {/* 提交区：说明、AI 生成、审查与提交 */}
      <div className="git-commit-box">
        <div className="git-commit-field">
          <textarea
            className="git-commit-input"
            rows={2}
            placeholder={generatingMessage ? "正在用 AI 生成提交说明…" : "提交说明"}
            aria-label="提交说明"
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            onKeyDown={(e) => {
              // 回车提交（与原来的单行输入框一致），Shift+回车换行；输入法选字时的回车不算
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void commit();
              }
            }}
          />
          <button
            type="button"
            className="mc-icon-button git-generate"
            aria-label="用 AI 生成提交说明"
            title={
              nothingStaged
                ? "先暂存要提交的更改"
                : ask
                  ? "使用 " + ask.provider + " · " + ask.name + " 生成提交说明"
                  : "请先在 Ask 选择模型"
            }
            onClick={generateCommitMessage}
            disabled={generatingMessage || nothingStaged}
          >
            <McIcons.Sparkle size={14} />
          </button>
        </div>
        {!nothingStaged && (
          <div
            className="settings-item-desc"
            style={{ overflowWrap: "anywhere" }}
            title={ask?.host}
          >
            {ask ? "Ask · " + ask.provider + " · " + ask.name : "AI 生成前请在 Ask 选择模型"}
          </div>
        )}
        <div className="git-commit-actions">
          <button
            type="button"
            className="mc-button"
            onClick={runReview}
            disabled={reviewing || committing || nothingStaged}
            title={nothingStaged ? "没有暂存的更改" : "用本地规则审查暂存的代码"}
          >
            {reviewing ? "审查中…" : "本地审查"}
          </button>
          <button
            type="button"
            className="mc-button mc-button--primary"
            onClick={commit}
            disabled={committing || reviewing || !commitMessage.trim() || nothingStaged}
            title={nothingStaged ? "没有暂存的更改" : "提交暂存的更改"}
          >
            {committing
              ? "提交中…"
              : nothingStaged
                ? "提交"
                : "提交 (" + stagedFiles.length + " 个已暂存)"}
          </button>
        </div>
        {opError && (
          <div className="git-error" role="alert">
            {opError}
          </div>
        )}
      </div>

      <div className="git-scroll">
        {/* 暂存的更改 */}
        {stagedFiles.length > 0 && (
          <div className="git-section" role="group" aria-label="暂存的更改">
            <div className="git-section-header">
              <span className="git-section-title">暂存的更改</span>
              <span className="git-count">{stagedFiles.length}</span>
              <button
                type="button"
                className="mc-icon-button"
                onClick={unstageAll}
                aria-label="取消全部暂存"
                title="取消全部暂存"
              >
                <McIcons.Minus size={14} />
              </button>
            </div>
            {stagedFiles.map((file) => (
              <FileRow key={file.path} file={file}>
                <button
                  type="button"
                  className="mc-icon-button"
                  onClick={() => unstageFile(file.path)}
                  aria-label={`取消暂存 ${splitName(file.path).name}`}
                  title="取消暂存"
                >
                  <McIcons.Minus size={14} />
                </button>
              </FileRow>
            ))}
          </div>
        )}

        {/* 更改 */}
        {changedFiles.length > 0 && (
          <div className="git-section" role="group" aria-label="更改">
            <div className="git-section-header">
              <span className="git-section-title">更改</span>
              <span className="git-count">{changedFiles.length}</span>
              <button
                type="button"
                className="mc-icon-button"
                onClick={stageAll}
                aria-label="暂存全部"
                title="暂存全部"
              >
                <McIcons.Plus size={14} />
              </button>
            </div>
            {changedFiles.map((file) => (
              <FileRow key={file.path} file={file}>
                {file.status !== "untracked" && (
                  <button
                    type="button"
                    className="mc-icon-button"
                    onClick={() => discardFile(file.path)}
                    aria-label={`放弃更改 ${splitName(file.path).name}`}
                    title="放弃更改"
                  >
                    <McIcons.Undo size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="mc-icon-button"
                  onClick={() => stageFile(file.path)}
                  aria-label={`暂存 ${splitName(file.path).name}`}
                  title="暂存"
                >
                  <McIcons.Plus size={14} />
                </button>
              </FileRow>
            ))}
          </div>
        )}

        {/* 无更改 */}
        {totalChanges === 0 && <div className="git-empty">没有更改</div>}

        {/* 本地代码审查结果 */}
        {showReview && (
          <div className="git-review" role="region" aria-label="本地代码审查">
            <div className="git-section-header">
              <span className="git-section-title">本地代码审查</span>
              <button
                type="button"
                className="mc-icon-button"
                aria-label="关闭审查结果"
                title="关闭"
                onClick={() => setShowReview(false)}
              >
                <McIcons.Close size={14} />
              </button>
            </div>

            {reviewing && (
              <div className="git-review-progress">
                <span>正在分析暂存的更改…</span>
                <div className="git-review-bar" aria-hidden="true" />
              </div>
            )}

            {!reviewing && reviewError && (
              <div className="git-error" role="alert">
                审查失败：{reviewError}
              </div>
            )}

            {!reviewing && summary && reviewResult && (
              <>
                <div className="git-review-summary">
                  <span>{summary.totalFiles} 个文件</span>
                  {summary.errors > 0 && <span data-severity="error">{summary.errors} 个错误</span>}
                  {summary.warnings > 0 && (
                    <span data-severity="warning">{summary.warnings} 个警告</span>
                  )}
                  {summary.infos > 0 && <span data-severity="info">{summary.infos} 条提示</span>}
                  <span className="git-review-duration">{reviewResult.duration} 毫秒</span>
                </div>

                {reviewResult.issues.length === 0 ? (
                  <div className="git-review-clean">
                    <McIcons.Check size={14} />
                    <span>没有发现问题</span>
                  </div>
                ) : (
                  <div className="git-issues">
                    {reviewResult.issues.map((issue) => (
                      <ReviewIssueItem
                        key={issue.id}
                        issue={issue}
                        onFix={() => handleFix(issue)}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default GitPanel;
