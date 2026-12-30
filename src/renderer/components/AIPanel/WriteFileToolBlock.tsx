/**
 * WriteFileToolBlock - 一次写文件：等待确认、确认、写入中、写完之后都是这一个组件。
 *
 * 确认时读一次磁盘上的内容，之后的差异一直以它为准：写完再去读，读到的已经是新内容了。
 * 点允许时再核对一遍：等待期间文件被改过的话，换成最新的差异重新问，不能拿旧的差异放行。
 */
import React, { memo, useEffect, useMemo, useState } from "react";
import { useFileStore, type ToolCallStatus } from "../../stores";
import type { EncodingId } from "../../../shared/types/encoding";
import { agentToolService } from "../../services/agentToolService";
import { diffLines } from "../../utils/lineDiff";
import { resolveWorkspacePath, splitPath } from "../../utils/paths";
import { revealHidden } from "../../utils/revealHidden";
import { DiffStat, DiffView } from "../diff/DiffView";
import { McIcons } from "../McIcons";
import { DiffBlock } from "./DiffBlock";
import { StatusMark } from "./StatusMark";
import { ToolConfirmCard, type ToolConfirm } from "./ToolConfirmCard";
import { toolIcon, toolLabel } from "./aiIcons";
import { declinedLabel } from "./toolSteps";

/** 写入之前的内容 */
type Before =
  | { kind: "loading" | "new" | "unknown" }
  | { kind: "text"; text: string; encoding?: EncodingId };

/** 还没写：磁盘上的就是。文件不存在和读不出来要分开，不能把读不出来的当成新文件 */
async function readFromDisk(path: string): Promise<Before> {
  try {
    const result = await window.mindcode?.fs?.readFile?.(path);
    if (result?.success && typeof result.data === "string") {
      return result.lossless === false
        ? { kind: "unknown" }
        : { kind: "text", text: result.data, encoding: result.encoding };
    }
    const found = await window.mindcode?.fs?.exists?.(path);
    return { kind: found?.success && found.data === false ? "new" : "unknown" };
  } catch {
    return { kind: "unknown" };
  }
}

/** 已经写过了（从历史里打开）：改之前的内容只留在那一次写入的检查点里。以前保存的记录没写是哪个，取最早的 */
function readFromCheckpoint(path: string, id: string | undefined): Before {
  const own = agentToolService
    .getCheckpoints()
    .filter((cp) => (id ? cp.id === id : cp.filePath === path))
    .sort((a, b) => a.timestamp - b.timestamp)[0];
  return own ? { kind: "text", text: own.originalContent } : { kind: "unknown" };
}

const sameContent = (a: Before, b: Before): boolean =>
  a.kind === "text" && b.kind === "text"
    ? a.text === b.text && a.encoding === b.encoding
    : a.kind === b.kind;

function useContentBefore(
  path: string,
  asking: boolean,
  finished: boolean,
  checkpointId: string | undefined,
): { before: Before; changed: boolean; recheck: () => Promise<boolean> } {
  const [before, setBefore] = useState<Before>({ kind: "loading" });
  /** 等待确认期间文件被改过，现在的差异是重新比的 */
  const [changed, setChanged] = useState(false);
  /** 一挂载就已经执行过，还是在眼前走完整个过程：取原内容的地方不同 */
  const [restored] = useState(finished);

  useEffect(() => {
    if (restored) {
      setBefore(readFromCheckpoint(path, checkpointId));
      return;
    }
    if (!asking) return; // 还没轮到，或者已经读过、正在写
    let cancelled = false;
    void readFromDisk(path).then((value) => {
      if (!cancelled) setBefore(value);
    });
    return () => {
      cancelled = true;
    };
  }, [path, asking, restored, checkpointId]);

  const recheck = async (): Promise<boolean> => {
    const now = await readFromDisk(path);
    if (sameContent(now, before)) return true;
    setBefore(now);
    setChanged(true);
    return false;
  };

  return { before, changed, recheck };
}

const WriteIcon = toolIcon("workspace_writeFile");
const WRITE_LABEL = toolLabel("workspace_writeFile");

interface WriteFileToolBlockProps {
  filePath: string;
  newContent: string;
  status: ToolCallStatus["status"];
  error?: string;
  /** 这次写入之前的备份 */
  checkpointId?: string;
  confirm?: ToolConfirm;
}

export const WriteFileToolBlock: React.FC<WriteFileToolBlockProps> = memo(
  ({ filePath: rawPath, newContent, status, error, checkpointId, confirm }) => {
    /** 只用来显示；读写都用 fullPath */
    const filePath = revealHidden(rawPath);
    const workspaceRoot = useFileStore((state) => state.workspaceRoot);
    const fullPath = resolveWorkspacePath(rawPath, workspaceRoot);
    const dirty = useFileStore((s) => s.openFiles.some((f) => f.path === fullPath && f.isDirty));
    const { before, changed, recheck } = useContentBefore(
      fullPath,
      Boolean(confirm),
      status !== "pending",
      checkpointId,
    );
    const [review, setReview] = useState<"kept" | "restored" | null>(null);
    useEffect(
      () =>
        agentToolService.subscribeCheckpoints?.((ids, action) => {
          if (checkpointId && ids.includes(checkpointId) && action !== "written") setReview(action);
        }),
      [checkpointId],
    );
    const oldContent = before.kind === "text" ? before.text : "";
    const lines = useMemo(() => diffLines(oldContent, newContent), [oldContent, newContent]);

    const row = (mark: string, detail?: string): React.ReactElement => (
      <div className="tool-block-compact tool-block-compact--static">
        <StatusMark status={mark} />
        <WriteIcon size={13} />
        <span className="tool-compact-label">{WRITE_LABEL}</span>
        <span className="tool-compact-path" title={filePath}>
          {filePath}
        </span>
        {detail && <span className="tool-block-detail">{detail}</span>}
      </div>
    );

    if (status === "failed") {
      const declined = declinedLabel({ status, error });
      return (
        <div className={`tool-block${declined ? "" : " expanded"}`}>
          {row(declined ? "declined" : "failed", declined ?? undefined)}
          {!declined && error && (
            <div className="tool-block-content">
              <div className="tool-block-section">
                <div className="tool-block-section-title tool-block-section-error">错误</div>
                <pre className="tool-block-error">{error}</pre>
              </div>
            </div>
          )}
        </div>
      );
    }

    if (status === "pending" && !confirm) {
      return <div className="tool-block">{row("pending", "等待确认")}</div>;
    }
    if (before.kind === "loading") return <div className="tool-block">{row("running")}</div>;

    const { name, dir } = splitPath(fullPath, workspaceRoot);
    if (confirm) {
      const isNew = before.kind === "new";
      return (
        <ToolConfirmCard
          confirm={{
            ...confirm,
            onAllow: () =>
              confirm.onAllow({
                path: fullPath,
                workspace: workspaceRoot,
                content: newContent,
                original: before.kind === "text" ? before.text : null,
                encoding: before.kind === "text" ? before.encoding : undefined,
              }),
          }}
          title={isNew ? "请求创建文件" : "请求写入文件"}
          allowLabel="写入文件"
          rejectLabel="取消"
          blocked={dirty || before.kind === "unknown"}
          recheck={recheck}
        >
          {dirty && <p role="alert">文件有未保存的编辑，请先保存或取消本次写入</p>}
          <p className="tool-confirm-note">
            {confirm.callId === "apply" ? "手动应用 · " : "Agent · "}
            {!isNew && "将替换整个文件，请核对删除行。"}
            {isNew
              ? "尚未创建文件。写入后将直接保存到磁盘。新文件无法自动还原。"
              : "尚未修改磁盘。写入工作区后可审阅或还原。"}
          </p>
          <div className="tool-confirm-file">
            <div className="tool-confirm-file-bar" title={filePath}>
              <McIcons.File size={13} />
              <span className="tool-confirm-file-name">{revealHidden(name)}</span>
              <span className="tool-confirm-file-dir">{revealHidden(dir)}</span>
              {isNew && (
                <span className="tool-confirm-file-new">
                  {lines.length > 0 ? `新文件 · ${lines.length} 行` : "空文件"}
                </span>
              )}
              {before.kind === "text" && (
                <DiffStat
                  added={lines.filter((l) => l.type === "added").length}
                  removed={lines.filter((l) => l.type === "removed").length}
                />
              )}
            </div>
            {changed && (
              <p className="tool-confirm-note">这个文件刚刚被改过，下面换成了最新的差异</p>
            )}
            {before.kind === "unknown" && (
              <p className="tool-confirm-note">读不到现在的内容，无法安全确认写入</p>
            )}
            {(lines.length > 0 || before.kind === "text") && (
              <DiffView before={oldContent} after={newContent} maxHeight={180} />
            )}
          </div>
        </ToolConfirmCard>
      );
    }

    return (
      <DiffBlock
        filePath={dir ? `${dir}/${name}` : name}
        oldContent={before.kind === "unknown" ? null : oldContent}
        newContent={newContent}
        status={
          status === "running"
            ? "正在写入…"
            : review === "restored"
              ? "已还原修改"
              : review === "kept"
                ? "已保留修改"
                : before.kind === "text"
                  ? "已写入工作区（待审阅）"
                  : "已写入工作区 · 无可用快照"
        }
      />
    );
  },
);

WriteFileToolBlock.displayName = "WriteFileToolBlock";
