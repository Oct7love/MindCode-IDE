import React, { useState } from "react";
import type { Plan } from "../../stores";
import { McIcons } from "../McIcons";
import "./ModeWork.css";

import type { Transfer, Proposal } from "./modeTransfer";

type CardPlan = Pick<Plan, "title"> &
  Partial<Pick<Plan, "goal" | "risks" | "assumptions">> & {
    tasks: (Omit<Plan["tasks"][number], "completed"> & { completed?: boolean })[];
  };
export function PlanCard({
  plan,
  current,
  onPrepare,
  onRevise,
  updateFailed,
  revised,
  onSelectionChange,
}: {
  plan: CardPlan;
  current?: boolean;
  onPrepare?: (p: Proposal) => void;
  onRevise?: () => void;
  updateFailed?: boolean;
  revised?: boolean;
  onSelectionChange?: () => void;
}): React.ReactElement {
  const [ids, select] = useState<string[]>([]);
  const tasks = plan.tasks.filter((t) => ids.includes(t.id));
  const missing = plan.tasks.filter(
    (t) => !ids.includes(t.id) && tasks.some((x) => x.dependsOn?.includes(t.id)),
  );
  const index = (id: string): number => plan.tasks.findIndex((t) => t.id === id) + 1;
  const prepare = (): void => {
    const lines = tasks.map((t) =>
      [
        index(t.id) + ". " + t.label,
        "涉及文件：" + (t.files?.join("、") || "待确认"),
        t.dependsOn?.length ? "依赖步骤：" + t.dependsOn.map(index).join("、") : "",
        "验收：" + (t.acceptance || "待确认"),
      ]
        .filter(Boolean)
        .join("\n"),
    );
    onPrepare?.({
      files: tasks.flatMap((t) => t.files ?? []),
      selectedSteps: tasks.map((t) => index(t.id) + ". " + t.label),
      label: "来自 Plan · 已选 " + tasks.length + " / " + plan.tasks.length + " 项",
      text: [
        "请仅执行《" + plan.title + "》中以下选中的任务，其他步骤不在执行范围。",
        plan.goal,
        ...lines,
      ]
        .filter(Boolean)
        .join("\n"),
    });
  };
  return (
    <section className="message-plan" aria-label={current ? "当前计划" : "历史计划"}>
      <div className="plan-header">
        <McIcons.ListChecks size={16} />
        <strong className="plan-title">{plan.title}</strong>
        <span>{current ? "当前计划" : "只读"}</span>
      </div>
      <p>{plan.goal || "目标待确认"}</p>
      {!!plan.assumptions?.length && <p>假设 · {plan.assumptions.join("、")}</p>}
      {current && revised && !ids.length && <p role="status">计划已更新，请重新选择任务</p>}
      {updateFailed && <p role="status">计划更新未完成，仍显示上次计划</p>}
      <div className="plan-stats">
        {plan.tasks.length} 项任务{current && " · 已选 " + tasks.length + " 项"}
      </div>
      {plan.tasks.map((t, i) => (
        <label key={t.id} className="plan-task">
          {current && (
            <input
              type="checkbox"
              aria-label={"选择任务 " + (i + 1) + " " + t.label}
              checked={ids.includes(t.id)}
              onChange={(e) => {
                onSelectionChange?.();
                select(e.target.checked ? [...ids, t.id] : ids.filter((id) => id !== t.id));
              }}
            />
          )}
          <span>
            <strong>
              {i + 1}. {t.label}
            </strong>
            <span className="plan-files">
              {t.files?.length ? "建议文件 · " + t.files.join(" · ") : "涉及文件待确认"}
            </span>
            {!!t.dependsOn?.length && <span>依赖步骤 {t.dependsOn.map(index).join("、")}</span>}
            <span>验收 · {t.acceptance || "待确认"}</span>
          </span>
        </label>
      ))}
      {!!plan.risks?.length && <p>风险 · {plan.risks.join("、")}</p>}
      {current && (
        <>
          <p className={missing.length ? "plan-warning" : undefined} role="status">
            {missing.length
              ? "请先补选依赖步骤 " + missing.map((t) => index(t.id)).join("、")
              : tasks.length
                ? "勾选仅指定执行范围"
                : "先选择要执行的任务"}
          </p>
          <div className="mode-actions">
            <button className="mc-button" onClick={onRevise}>
              补充要求
            </button>
            <button
              className="mc-button mc-button--primary"
              disabled={!tasks.length || !!missing.length || !onPrepare}
              onClick={prepare}
            >
              交给 Agent
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export function TransferCard({
  draft,
  permission,
  name,
  issue,
  onCancel,
  onSend,
  busy,
  hasDraft,
  onEdit,
}: {
  draft: Transfer;
  permission: string;
  name: string;
  issue: string;
  onCancel: () => void;
  onSend: () => void;
  busy: boolean;
  hasDraft: boolean;
  onEdit: (text: string) => void;
}): React.ReactElement {
  return (
    <section className="transfer-card" aria-label="交接预览">
      {draft.selectedSteps ? (
        <details>
          <summary>{draft.label} · 查看内容</summary>
          <pre tabIndex={0}>{draft.text}</pre>
        </details>
      ) : (
        <label>
          {draft.label} · 仅保留要执行的建议
          <textarea
            aria-label="交接建议"
            value={draft.text}
            onChange={(e) => onEdit(e.target.value)}
          />
        </label>
      )}
      {draft.selectedSteps && (
        <div className="transfer-scope">{draft.selectedSteps.join("　")}</div>
      )}
      <div>发给 Agent · {name}</div>
      <div>本次权限 · {permission}</div>
      <div role="status">{issue || (busy ? "请等待当前任务和队列结束" : "沿用本对话上下文")}</div>
      {hasDraft && <div>下方草稿、引用和附件不会一起发送</div>}
      <div className="mode-actions">
        <button className="mc-button" onClick={onCancel}>
          取消交接
        </button>
        <button
          className="mc-button mc-button--primary"
          disabled={busy || !!issue || !draft.text.trim()}
          onClick={onSend}
        >
          {draft.selectedSteps ? "发送选中任务" : "发送建议"}
        </button>
      </div>
    </section>
  );
}
