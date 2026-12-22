/**
 * “待确认的修改”卡片：Agent 写过的文件在这里汇总，可以逐个或一次性接受 / 撤销。
 *
 * 数据来自 agentToolService 的检查点（每次写文件前保存的原内容）。同一个文件被写多次会有
 * 多个检查点，这里合并成一行：行数与撤销都以最早那个检查点（真正的原内容）为准。
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { agentToolService, type CheckpointEntry } from "../../services/agentToolService";
import { useFileStore } from "../../stores";
import { splitPath } from "../../utils/paths";
import { McIcons } from "../McIcons";
import { countLineChanges, type LineChanges } from "./lineChanges";
import "./PendingChanges.css";

const POLL_MS = 2000;

interface FileChange {
  filePath: string;
  /** 这个文件的全部检查点，最早的在前 */
  ids: string[];
  originalContent: string;
}

function groupByFile(checkpoints: CheckpointEntry[]): FileChange[] {
  const byPath = new Map<string, FileChange>();
  for (const cp of [...checkpoints].sort((x, y) => x.timestamp - y.timestamp)) {
    const existing = byPath.get(cp.filePath);
    if (existing) existing.ids.push(cp.id);
    else {
      byPath.set(cp.filePath, {
        filePath: cp.filePath,
        ids: [cp.id],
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
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const changes = useMemo(() => groupByFile(checkpoints), [checkpoints]);

  // 读每个文件现在的内容，和原内容比出增删行数；读不出来就不显示行数
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      changes.map(async (change): Promise<[string, LineChanges] | null> => {
        try {
          const result = await window.mindcode?.fs?.readFile?.(change.filePath);
          if (!result?.success || typeof result.data !== "string") return null;
          return [change.filePath, countLineChanges(change.originalContent, result.data)];
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      setStats(Object.fromEntries(entries.filter((entry) => entry !== null)));
    });
    return () => {
      cancelled = true;
    };
  }, [changes]);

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
    for (const change of changes) await undo(change);
    setBusy(false);
    refresh();
  }, [changes, undo, refresh]);

  if (changes.length === 0) return null;

  return (
    <section className="pending-changes" data-testid="pending-changes" aria-label="待确认的修改">
      <div className="pending-changes-header">
        <button
          type="button"
          className="pending-changes-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <McIcons.ChevronDown size={12} /> : <McIcons.ChevronRight size={12} />}
          <span>{changes.length} 个文件待确认</span>
        </button>
        <div className="pending-changes-actions">
          <button
            type="button"
            className="pending-changes-btn"
            disabled={busy}
            onClick={() => void undoAll()}
          >
            全部撤销
          </button>
          <button
            type="button"
            className="pending-changes-btn pending-changes-btn--accept"
            disabled={busy}
            onClick={() => changes.forEach(accept)}
          >
            全部接受
          </button>
        </div>
      </div>

      {expanded && (
        <ul className="pending-changes-list">
          {changes.map((change) => {
            const { name, dir } = splitPath(change.filePath, workspaceRoot);
            const stat = stats[change.filePath];
            const error = errors[change.filePath];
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
                    title="撤销这个文件的修改"
                    aria-label={`撤销 ${name}`}
                    disabled={busy}
                    onClick={() => void undoOne(change)}
                  >
                    <McIcons.Undo size={13} />
                  </button>
                  <button
                    type="button"
                    className="mc-icon-button"
                    title="接受这个文件的修改"
                    aria-label={`接受 ${name}`}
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
