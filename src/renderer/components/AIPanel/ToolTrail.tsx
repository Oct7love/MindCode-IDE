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
import { summarizeSteps, toSegments } from "./toolSteps";
import "./ToolBlock.css";

/** 不超过这么多步就平铺 */
const FLAT_STEPS = 2;

interface ToolTrailProps {
  calls: ToolCallStatus[];
  /** 这条回复还在进行，正文还没开始 */
  active: boolean;
  onCopy?: (content: string) => void;
}

type StepProps = Pick<ToolTrailProps, "onCopy"> & { call: ToolCallStatus };

const Step: React.FC<StepProps> = ({ call, onCopy }) => (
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
      onCopy={onCopy}
    />
  </>
);

const StepGroup: React.FC<ToolTrailProps> = ({ calls, active, onCopy }) => {
  const [open, setOpen] = useState(false);
  const { text, failed } = summarizeSteps(calls);
  let visible: ToolCallStatus[] = [];
  if (open) visible = calls;
  else if (active) visible = calls.slice(-1);

  let status = "success";
  if (active) status = "running";
  else if (failed > 0) status = "failed";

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
            <Step key={call.id} call={call} onCopy={onCopy} />
          ))}
        </div>
      )}
    </div>
  );
};

export const ToolTrail: React.FC<ToolTrailProps> = memo(({ calls, active, onCopy }) => {
  const segments = toSegments(calls);
  return (
    <>
      {segments.map((segment, i) => {
        if (segment.kind === "write") {
          return <Step key={segment.call.id} call={segment.call} onCopy={onCopy} />;
        }
        if (segment.calls.length <= FLAT_STEPS) {
          return segment.calls.map((call) => <Step key={call.id} call={call} onCopy={onCopy} />);
        }
        return (
          <StepGroup
            key={segment.calls[0].id}
            calls={segment.calls}
            active={active && i === segments.length - 1}
            onCopy={onCopy}
          />
        );
      })}
    </>
  );
});

ToolTrail.displayName = "ToolTrail";
