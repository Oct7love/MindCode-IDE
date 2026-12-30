import React, { useState } from "react";
import { updateEvent, useTrial } from "../../services/useTrial";

export function IsolationTrial(): React.JSX.Element {
  const trial = useTrial();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const recoveryHint = trial?.available
    ? "上次隔离测试的清理尚未确认。请点击下方按钮重新检查并清理副本。"
    : "上次隔离测试的清理尚未确认。请在已登记的开发环境中重新检查。";
  async function change(action: "recover" | "enable" | "disable"): Promise<void> {
    setBusy(true);
    setMessage("");
    try {
      const result = await window.mindcode.agentApproval({ kind: "trial", action });
      setMessage(
        result.trial?.recovery
          ? "仍未确认副本已清理，请稍后重新检查。"
          : (result.error ??
              (action === "recover" ? "已核对清理状态，自检通过。试用仍关闭。" : "")),
      );
    } catch {
      setMessage("未能确认本机试用状态，请重新检查。");
    } finally {
      setBusy(false);
      window.dispatchEvent(new Event(updateEvent));
    }
  }
  return (
    <div className="settings-item iso-trial">
      <div className="settings-item-head">
        <span className="settings-item-label">隔离测试自动运行 · 本机试用</span>
        <button
          className="iso-switch"
          type="button"
          role="switch"
          aria-label="隔离测试自动运行"
          aria-checked={!!trial?.enabled}
          disabled={busy || !trial?.available || trial.recovery}
          onClick={() => void change(trial?.enabled ? "disable" : "enable")}
        >
          <span />
        </button>
      </div>
      <div role="status" className="settings-item-desc">
        {busy
          ? "正在核对本机环境…"
          : message ||
            (trial?.recovery ? recoveryHint : trial?.message) ||
            (!trial?.available
              ? "仅限已登记的 Apple Silicon Mac 开发环境。"
              : trial.enabled
                ? "本次启动期间可用。关闭将撤销本次授权并停止自动测试。"
                : "默认关闭。开启后仅本次启动期间可用。")}
      </div>
      {trial?.recovery && (
        <button
          className="permission-button"
          disabled={busy || !trial.available}
          onClick={() => void change("recover")}
        >
          重新检查并清理副本
        </button>
      )}
      <div className="iso-trial-help">
        <strong>每条消息单独授权</strong>
        <p>
          在 Agent 的「帮我批准」中选择一份已保存的 Node
          测试，发送前核对账号和范围。独立审核可能产生费用。
        </p>
        <p>审核通过后仅在只读、无网络的 Linux 副本里运行一次。许可 5 分钟内有效，不回写项目。</p>
        <p>文件修改需另行授权。普通终端、Debug 和 Vitest 仍由你启动。</p>
      </div>
    </div>
  );
}
