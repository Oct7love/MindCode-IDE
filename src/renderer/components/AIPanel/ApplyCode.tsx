/**
 * ApplyCode - 点了代码块上的“应用”之后：和 Agent 写文件用同一张确认卡片。
 *
 * 代码块往往只是文件的一小段，而写入会换掉整个文件，所以必须先看到差异、点了允许才写；
 * 写入同样留备份，之后能在“待确认的修改”里撤销。
 */
import React, { useState } from "react";
import { useFileStore, type ToolCallStatus } from "../../stores";
import { agentToolService, type WriteApproval } from "../../services/agentToolService";
import { resolveWorkspacePath, splitPath } from "../../utils/paths";
import { WriteFileToolBlock } from "./WriteFileToolBlock";
import "./ToolBlock.css";

export interface ApplyRequest {
  id: number;
  path: string;
  content: string;
  /** 有了结果：写进去了没有 */
  settle: (written: boolean) => void;
}

interface ApplyCodeProps {
  request: ApplyRequest;
  /** 用户拒绝，收走卡片 */
  onCancel: () => void;
}

export const ApplyCode: React.FC<ApplyCodeProps> = ({ request, onCancel }) => {
  const { path, content, settle } = request;
  const [state, setState] = useState<
    Pick<ToolCallStatus, "status" | "error"> & { checkpointId?: string }
  >({ status: "pending" });

  const write = async (approval?: WriteApproval): Promise<void> => {
    setState({ status: "running" });
    const result = await agentToolService.execute(
      "workspace_writeFile",
      { path, content },
      approval,
    );
    const { success, error, checkpointId } = result;
    setState({ status: success ? "success" : "failed", error, checkpointId });
    settle(success);
    if (!success) return;
    const fullPath = resolveWorkspacePath(path, useFileStore.getState().workspaceRoot);
    await useFileStore.getState().openFileByPath(fullPath, splitPath(fullPath).name);
  };
  const reject = (): void => {
    settle(false);
    onCancel();
  };

  return (
    <WriteFileToolBlock
      filePath={path}
      newContent={content}
      {...state}
      confirm={
        state.status === "pending"
          ? { callId: "apply", onAllow: (approval) => void write(approval), onReject: reject }
          : undefined
      }
    />
  );
};
