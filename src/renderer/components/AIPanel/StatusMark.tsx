import React from "react";
import { McIcons } from "../McIcons";

type Kind = "pending" | "running" | "success" | "failed" | "declined" | "warn";

function kindOf(status: string): Kind {
  if (status === "success" || status === "ok") return "success";
  if (status === "failed" || status === "fail") return "failed";
  if (status === "declined") return "declined";
  if (status === "running") return "running";
  if (status === "warn") return "warn";
  return "pending";
}

/**
 * 追踪条开头的状态标记：成功 / 失败 / 警告是图标，用户没让执行的是灰色的叉，进行中是转圈，等待是一个点。
 * 工具调用和思考轨迹共用；不认识的状态按等待显示。
 */
export const StatusMark: React.FC<{ status: string }> = ({ status }) => {
  const kind = kindOf(status);
  return (
    <span className={`tool-status tool-status--${kind}`}>
      {kind === "success" && <McIcons.Check size={12} />}
      {(kind === "failed" || kind === "declined") && <McIcons.Close size={12} />}
      {kind === "warn" && <McIcons.Warning size={12} />}
      {kind === "running" && <span className="tool-status-spinner" />}
      {kind === "pending" && <McIcons.Dot size={12} />}
    </span>
  );
};
