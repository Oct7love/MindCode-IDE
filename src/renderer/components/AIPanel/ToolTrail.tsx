/**
 * ToolTrail - 一条回复里的工具记录。
 *
 * 相邻的读取、搜索、命令是一段过程：两步以内平铺，再多就收成一行汇总（进行中另外显示最新一步）。
 * 写文件的差异是结果，不收进去。模型在两次调用之间说的话，显示在对应那一步的上方。
 */
import React, { memo, useState } from "react";
import { revealHidden } from "../../utils/revealHidden";
import type { ApprovalLog } from "../../../shared/agentPermissions";
import type { ToolCallStatus } from "../../stores";
import { MarkdownRenderer } from "../MarkdownRenderer";
import { McIcons } from "../McIcons";
import { TestTrail } from "./IsolationControl";
import { StatusMark } from "./StatusMark";
import { ToolBlock } from "./ToolBlock";
import type { ToolConfirm } from "./ToolConfirmCard";
import { summarizeSteps, toSegments } from "./toolSteps";
import "./ToolBlock.css";

/** 不超过这么多步就平铺 */
const FLAT_STEPS = 2;

interface ToolTrailProps {
  calls: ToolCallStatus[];
  /** 这条回复还在进行，正文还没开始 */
  active: boolean;
  /** 正在等用户决定的那一次调用 */
  confirm?: ToolConfirm;
  onCopy?: (content: string) => void;
}

type StepProps = Omit<ToolTrailProps, "calls" | "active"> & { call: ToolCallStatus };

function CommandInfo({
  log,
  status,
}: {
  log: ApprovalLog;
  status: ToolCallStatus["status"];
}): React.ReactElement | null {
  const p = log.preview;
  if (!p) return null;
  const e = log.execution;
  if (!e && status === "pending")
    return (
      <div className="command-preview">
        <div>
          本机程序 <bdi>{revealHidden(p.program)}</bdi>
        </div>
        <div>
          参数 <bdi>{revealHidden(JSON.stringify(p.args))}</bdi>
        </div>
        <div>
          工作目录 <bdi>{revealHidden(p.cwd)}</bdi>
        </div>
      </div>
    );
  if (!e)
    return status === "running" ? (
      <strong>{log.stopping ? "正在停止本机命令…" : "正在启动或运行本机命令…"}</strong>
    ) : null;
  const reason = {
    cancel: "已请求取消",
    timeout: "运行超时",
    limit: "输出超过 1 MiB",
    scope: "授权范围已变更",
    exit: "本机命令",
    startup: "启动异常",
  }[e.reason];
  const state = {
    finished: "已结束",
    stopped: "受管进程组已停止",
    unknown: "未能确认停止，请检查进程",
    notStarted: "未执行",
  }[e.state];
  return (
    <div className="command-preview">
      <strong>
        {reason} · {state}
      </strong>
      <div>
        {e.code !== null && "退出码 " + e.code + " · "}
        {e.signal && e.signal + " · "}
        {e.elapsedMs} ms · 输出 {e.bytes} B
      </div>
      {e.state !== "notStarted" && (
        <details>
          <summary>
            期间观察到 {e.changed.length} 个路径变化{e.partial ? " · 仅部分范围" : ""}
          </summary>
          {e.changed.map((name) => (
            <div key={name}>
              <bdi>{revealHidden(name)}</bdi>
            </div>
          ))}
          仅比较项目文件元数据，可能包含你的修改。项目外、隐藏文件及独立后台进程未核实，不会自动还原。
        </details>
      )}
    </div>
  );
}

const Step: React.FC<StepProps> = ({ call, confirm, onCopy }) => (
  <>
    {call.note && (
      <div className="tool-note">
        <MarkdownRenderer content={call.note} />
      </div>
    )}
    {call.approvalLog?.test ? (
      <TestTrail entry={call.approvalLog} status={call.status} />
    ) : (
      call.approvalLog && (
        <div className="permission-log" role="status" data-state={call.approvalLog.decision}>
          <strong>
            {
              {
                reviewing: "等待自动审核",
                manual:
                  call.approvalLog.manualMode || call.name === "terminal_execute"
                    ? "由我确认"
                    : "转由你确认",
                approved: "自动审核通过",
                denied: "自动审核拒绝",
                cancelled: "审核已取消",
              }[call.approvalLog.decision]
            }
          </strong>
          <span>{call.approvalLog.reason}</span>
          <CommandInfo log={call.approvalLog} status={call.status} />
          {call.approvalLog.decision === "reviewing" && (
            <span>· {String(call.args.path ?? "")}</span>
          )}
          {call.approvalLog.reviews > 0 && <span>· 已审核 {call.approvalLog.reviews} 次</span>}
        </div>
      )
    )}
    {!call.approvalLog?.test && call.approvalLog?.decision === "denied" && (
      <div className="tool-block">未写入 · {String(call.args.path ?? "")}</div>
    )}
    {call.approvalLog?.decision !== "denied" &&
      call.approvalLog?.decision !== "reviewing" &&
      !(
        call.approvalLog?.decision === "approved" &&
        (call.status === "pending" || call.status === "running")
      ) && (
        <ToolBlock
          id={call.id}
          name={call.name}
          args={call.args}
          status={call.status}
          result={call.result}
          error={call.error}
          checkpointId={call.checkpointId}
          confirm={confirm?.callId === call.id ? confirm : undefined}
          onCopy={onCopy}
        />
      )}
  </>
);

const StepGroup: React.FC<ToolTrailProps> = ({ calls, active, confirm, onCopy }) => {
  const [open, setOpen] = useState(false);
  const { text, failed, declined } = summarizeSteps(calls);
  // 正在执行或等着确认的那一步，不管排在哪里都要露在外面：确认卡片就在它上面，藏起来任务就卡死了
  const current = calls.find((c) => c.status === "running" || c.status === "pending");
  let visible: ToolCallStatus[] = [];
  if (open) visible = calls;
  else if (current) visible = [current];
  else if (active) visible = calls.slice(-1);

  let status = "success";
  if (active || current) status = "running";
  else if (failed === calls.length) status = "failed";
  else if (failed > 0) status = "warn";
  else if (declined.length > 0) status = "declined";

  return (
    <div className={`tool-steps${open ? " expanded" : ""}`}>
      <button
        type="button"
        className="tool-steps-summary"
        aria-expanded={open}
        aria-label={[text, ...(failed > 0 ? [`${failed} 步失败`] : []), ...declined].join("，")}
        onClick={() => setOpen(!open)}
      >
        <StatusMark status={status} />
        <span className="tool-steps-text" title={text}>
          {text}
        </span>
        {failed > 0 && <span className="tool-steps-failed">{failed} 步失败</span>}
        {declined.length > 0 && <span className="tool-block-detail">{declined.join("、")}</span>}
        <McIcons.ChevronRight size={11} className="tool-compact-chevron" />
      </button>
      {visible.length > 0 && (
        <div className="tool-steps-list">
          {visible.map((call) => (
            <Step key={call.id} call={call} confirm={confirm} onCopy={onCopy} />
          ))}
        </div>
      )}
    </div>
  );
};

export const ToolTrail: React.FC<ToolTrailProps> = memo(({ calls, active, confirm, onCopy }) => {
  const segments = toSegments(calls);
  const step = (call: ToolCallStatus): React.ReactElement => (
    <Step key={call.id} call={call} confirm={confirm} onCopy={onCopy} />
  );
  return (
    <>
      {segments.map((segment, i) => {
        if (segment.kind === "write") return step(segment.call);
        if (segment.calls.length <= FLAT_STEPS) return segment.calls.map(step);
        return (
          <StepGroup
            key={segment.calls[0].id}
            calls={segment.calls}
            active={active && i === segments.length - 1}
            confirm={confirm}
            onCopy={onCopy}
          />
        );
      })}
    </>
  );
});

ToolTrail.displayName = "ToolTrail";
