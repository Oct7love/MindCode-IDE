/**
 * “待审阅的修改”卡片：Agent 写过的文件在这里汇总，可以逐个或一次性接受 / 撤销。
 *
 * 数据来自 agentToolService 的检查点（每次写文件前保存的原内容）。同一个文件被写多次会有
 * 多个检查点，这里合并成一行：行数与撤销都以最早那个检查点（真正的原内容）为准。
 */
import { useShallow } from "zustand/react/shallow";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { agentToolService, type CheckpointEntry } from "../../services/agentToolService";
import { useFileStore } from "../../stores";
import { splitPath } from "../../utils/paths";
import { McIcons } from "../McIcons";
import { countLineChanges, type LineChanges } from "./lineChanges";
import "./PendingChanges.css";

interface FileChange {
  filePath: string;
  /** 这个文件的全部检查点，最早的在前 */
  ids: string[];
  latest: CheckpointEntry;
  originalContent: string;
}

function groupByFile(checkpoints: CheckpointEntry[]): FileChange[] {
  const byPath = new Map<string, FileChange>();
  for (const cp of [...checkpoints].sort((x, y) => x.timestamp - y.timestamp)) {
    const existing = byPath.get(cp.filePath);
    if (existing) {
      existing.ids.push(cp.id);
      existing.latest = cp;
    } else {
      byPath.set(cp.filePath, {
        filePath: cp.filePath,
        ids: [cp.id],
        latest: cp,
        originalContent: cp.originalContent,
      });
    }
  }
  return [...byPath.values()];
}

const signature = (checkpoints: CheckpointEntry[]): string =>
  checkpoints.map((cp) => cp.id).join("|");

export const PendingChanges: React.FC = () => {
  const workspaceRoot = useFileStore((state) => state.workspaceRoot);
  const [checkpoints, setCheckpoints] = useState<CheckpointEntry[]>(() =>
    agentToolService.getCheckpoints(),
  );
  const [stats, setStats] = useState<Record<string, LineChanges>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState(true);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback((): void => {
    const next = agentToolService.getCheckpoints();
    setCheckpoints((prev) => (signature(prev) === signature(next) ? prev : next));
  }, []);

  useEffect(() => {
    return agentToolService.subscribeCheckpoints(refresh);
  }, [refresh]);

  const changes = useMemo(() => groupByFile(checkpoints), [checkpoints]);

  const dirtyFiles = useFileStore(
    useShallow((s) => s.openFiles.filter((f) => f.isDirty).map((f) => f.path)),
  );
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [batch, setBatch] = useState("");
  const [revision, recheck] = React.useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (!changes.length) return;
    let timer: ReturnType<typeof setTimeout>;
    const update = (): void => {
      clearTimeout(timer);
      timer = setTimeout(recheck, 100);
    };
    const off = window.mindcode?.onFileSystemChange?.(update);
    window.addEventListener("focus", update);
    return () => {
      clearTimeout(timer);
      off?.();
      window.removeEventListener("focus", update);
    };
  }, [changes]);

  // 预检仅用于展示。服务在执行还原前仍要重新核验最新磁盘内容。
  useEffect(() => {
    let cancelled = false;
    const next: Record<string, LineChanges> = {};
    const issues: Record<string, string> = {};
    void Promise.all(
      changes.map(async ({ filePath, latest, originalContent }) => {
        if (latest.workspace !== undefined && latest.workspace !== workspaceRoot) {
          issues[filePath] = "请切回原项目审阅";
          return;
        }
        if (dirtyFiles.includes(filePath)) {
          issues[filePath] = "有未保存的编辑，已暂停还原";
          return;
        }
        try {
          const result = await window.mindcode?.fs?.readFile?.(filePath, latest.encoding);
          if (!result?.success || typeof result.data !== "string" || result.lossless === false) {
            issues[filePath] = "无法核对文件，不能还原";
            return;
          }
          next[filePath] = countLineChanges(originalContent, result.data);
          if (
            latest.writtenContent !== result.data ||
            (latest.encoding && result.encoding && latest.encoding !== result.encoding)
          )
            issues[filePath] = "写入后文件内容或编码有变化，已暂停还原";
        } catch {
          issues[filePath] = "无法读取，不能还原";
        }
      }),
    ).then(() => {
      if (!cancelled) {
        setStats(next);
        setProblems(issues);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [changes, dirtyFiles, workspaceRoot, revision, expanded]);
  const ready = changes.filter((c) => stats[c.filePath] && !problems[c.filePath]);

  const accept = useCallback(
    (change: FileChange): void => {
      change.ids.forEach((id) => agentToolService.confirmCheckpoint(id));
      refresh();
    },
    [refresh],
  );

  /** 撤销一个文件：写回最早的原内容，成功后其余检查点一并作废。返回是否成功 */
  const undo = useCallback(async (change: FileChange): Promise<boolean> => {
    const [oldest, ...newer] = change.ids;
    const result = await agentToolService.rollback(oldest);
    if (!result.success) {
      setErrors((prev) => ({ ...prev, [change.filePath]: result.error || "撤销失败" }));
      return false;
    }
    newer.forEach((id) => agentToolService.confirmCheckpoint(id));
    setErrors((prev) => {
      const { [change.filePath]: _cleared, ...rest } = prev;
      return rest;
    });
    return true;
  }, []);

  const undoOne = useCallback(
    async (change: FileChange): Promise<void> => {
      setBusy(true);
      await undo(change);
      setBusy(false);
      refresh();
    },
    [undo, refresh],
  );

  const undoAll = useCallback(async (): Promise<void> => {
    setBusy(true);
    let count = 0;
    for (const change of ready) if (await undo(change)) count++;
    setBatch("已还原 " + count + " 个 · 跳过 " + (changes.length - count) + " 个");
    setBusy(false);
    refresh();
  }, [changes, ready, undo, refresh]);

  if (changes.length === 0) return null;

  return (
    <section className="pending-changes" data-testid="pending-changes" aria-label="待审阅的修改">
      <div className="pending-changes-header">
        <button
          type="button"
          className="pending-changes-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <McIcons.ChevronDown size={12} /> : <McIcons.ChevronRight size={12} />}
          <span>{changes.length} 个文件待审阅</span>
        </button>
        <div className="pending-changes-actions">
          <button
            type="button"
            className="mc-button"
            disabled={busy || !ready.length}
            onClick={() => void undoAll()}
          >
            还原 {ready.length} 个文件
          </button>
          <button
            type="button"
            className="mc-button mc-button--primary"
            disabled={busy}
            onClick={() => changes.forEach(accept)}
          >
            保留修改
          </button>
        </div>
      </div>

      {batch && (
        <div role="status" className="pending-changes-error">
          {batch}
        </div>
      )}
      {expanded && (
        <ul className="pending-changes-list">
          {changes.map((change) => {
            const { name, dir } = splitPath(change.filePath, workspaceRoot);
            const stat = stats[change.filePath];
            const error = problems[change.filePath] || errors[change.filePath];
            return (
              <li key={change.filePath} className="pending-changes-item">
                <div className="pending-changes-row">
                  <McIcons.File size={13} />
                  <span className="pending-changes-name" title={change.filePath}>
                    {name}
                  </span>
                  <span className="pending-changes-dir">{dir}</span>
                  {stat && (
                    <span className="pending-changes-stat">
                      <span className="pending-changes-added" data-testid="change-added">
                        +{stat.added}
                      </span>
                      <span className="pending-changes-removed" data-testid="change-removed">
                        -{stat.removed}
                      </span>
                    </span>
                  )}
                  <button
                    type="button"
                    className="mc-icon-button"
                    title="还原这个文件的修改"
                    aria-label={`还原 ${name}`}
                    disabled={busy || !ready.includes(change)}
                    onClick={() => void undoOne(change)}
                  >
                    <McIcons.Undo size={13} />
                  </button>
                  <button
                    type="button"
                    className="mc-icon-button"
                    title="保留这个文件的修改"
                    aria-label={`保留 ${name}`}
                    disabled={busy}
                    onClick={() => accept(change)}
                  >
                    <McIcons.Check size={13} />
                  </button>
                </div>
                {error && (
                  <div className="pending-changes-error" role="alert">
                    {error}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
