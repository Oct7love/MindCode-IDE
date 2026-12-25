/**
 * ToolTrail - 一条回复里的工具记录。
 *
 * 相邻的读取、搜索、命令是一段过程：两步以内平铺，再多就收成一行汇总（进行中另外显示最新一步）。
 * 写文件的差异是结果，不收进去。模型在两次调用之间说的话，显示在对应那一步的上方。
 */
import React, { memo, useState } from "react";
import type { ToolCallStatus } from "../../stores";
import { MarkdownRenderer } from "../MarkdownRenderer";
import { McIcons } from "../McIcons";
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

const Step: React.FC<StepProps> = ({ call, confirm, onCopy }) => (
  <>
    {call.note && (
      <div className="tool-note">
        <MarkdownRenderer content={call.note} />
      </div>
    )}
    <ToolBlock
      id={call.id}
      name={call.name}
      args={call.args}
      status={call.status}
      result={call.result}
      error={call.error}
      confirm={confirm?.callId === call.id ? confirm : undefined}
      onCopy={onCopy}
    />
  </>
);

const StepGroup: React.FC<ToolTrailProps> = ({ calls, active, confirm, onCopy }) => {
  const [open, setOpen] = useState(false);
  const { text, failed } = summarizeSteps(calls);
  // 进行到哪一步：同一轮里后面可能还排着别的调用，不能只看最后一个，否则等待确认的那一步会被藏起来
  const current = calls.find((c) => c.status === "running" || c.status === "pending");
  let visible: ToolCallStatus[] = [];
  if (open) visible = calls;
  else if (active) visible = [current ?? calls[calls.length - 1]];

  let status = "success";
  if (active) status = "running";
  else if (failed === calls.length) status = "failed";
  else if (failed > 0) status = "warn";

  return (
    <div className={`tool-steps${open ? " expanded" : ""}`}>
      <button
        type="button"
        className="tool-steps-summary"
        aria-expanded={open}
        aria-label={failed > 0 ? `${text}，${failed} 步失败` : text}
        onClick={() => setOpen(!open)}
      >
        <StatusMark status={status} />
        <span className="tool-steps-text" title={text}>
          {text}
        </span>
        {failed > 0 && <span className="tool-steps-failed">{failed} 步失败</span>}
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
