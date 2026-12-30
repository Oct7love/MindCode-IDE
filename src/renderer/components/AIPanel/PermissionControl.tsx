import React, { useEffect, useRef, useState } from "react";
import {
  FILE_LIMIT,
  REVIEW_LIMIT,
  reviewableSource,
  type TaskPermission,
} from "../../../shared/agentPermissions";
import { McIcons } from "../McIcons";
import "./PermissionControl.css";

interface Props {
  children?: React.ReactNode;
  value: TaskPermission;
  change: (next: TaskPermission) => void;
  candidates: string[];
  root: string | null;
  account: string;
}
export function PermissionControl({
  value,
  change,
  candidates,
  children,
  root,
  account,
}: Props): React.JSX.Element {
  const [panel, setPanel] = useState<"choices" | "scope" | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const automatic = value.policy === "review";
  const available = !!root && !!account;
  const prefix = root?.replace(/\\/g, "/") + "/";
  const options = [
    ...new Set([
      ...value.files,
      ...candidates
        .map((f) => f.replace(/\\/g, "/"))
        .map((f) => (f.startsWith(prefix) ? f.slice(prefix.length) : f)),
    ]),
  ].filter(reviewableSource);
  const selectedFiles = files.filter((f) => options.includes(f));
  const conflict = (value.test?.rehearsal || value.test?.autoRun) && selectedFiles.length > 0;
  const choice = value.test?.autoRun ? "自动运行" : "演练";
  function close(): void {
    setPanel(null);
    trigger.current?.focus();
  }
  function scope(): void {
    setFiles(value.files);
    setPanel("scope");
  }
  useEffect(() => {
    if (!panel) return;
    const target = wrapper.current?.querySelector<HTMLElement>(
      panel === "choices" ? '[aria-checked="true"]' : ".permission-title",
    );
    target?.focus();
    const outside = (e: PointerEvent): void => {
      if (!wrapper.current?.contains(e.target as Node)) setPanel(null);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [panel]);
  useEffect(() => setPanel(null), [account, root]);
  return (
    <div
      className="permission-row"
      ref={wrapper}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setPanel(null);
      }}
      onKeyDown={(e) => {
        if (e.repeat && e.key === "Enter") {
          e.preventDefault();
          return;
        }
        if (e.key === "Escape" && panel) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key) || panel === "scope") return;
        e.preventDefault();
        if (!panel) {
          setPanel("choices");
          return;
        }
        const items = Array.from(
          wrapper.current!.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]:enabled'),
        );
        const index = items.findIndex((i) => i === document.activeElement);
        items[
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? items.length - 1
              : (index + (e.key === "ArrowUp" ? -1 : 1) + items.length) % items.length
        ]?.focus();
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="permission-button permission-trigger"
        aria-haspopup="menu"
        aria-expanded={!!panel}
        onClick={() => setPanel(panel ? null : "choices")}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="M12 2 3.8 5.5v6c0 4.7 4.8 8.7 8.2 10.3 3.4-1.6 8.2-5.6 8.2-10.3v-6Z" />
          <path d="m8 12 3 3 5-6" />
        </svg>
        {automatic ? "帮我批准" : "由我确认"}
        <McIcons.ChevronDown size={11} />
      </button>
      {automatic ? (
        <button className="permission-link" type="button" onClick={scope}>
          {value.files.length
            ? "本次已选 " + value.files.length + " 个文件"
            : "未选文件 · 仍需确认"}
        </button>
      ) : (
        <span>写入和命令逐次确认</span>
      )}
      {children}
      {panel === "choices" && (
        <div className="ai-mode-menu permission-popup" role="menu" aria-label="Agent 权限">
          {(["manual", "review", "full"] as const).map((key, i) => (
            <button
              type="button"
              className="ai-mode-option"
              key={key}
              role="menuitemradio"
              aria-checked={value.policy === key}
              disabled={i === 2 || (i === 1 && !available)}
              onClick={() => {
                if (i === 0) {
                  change({ policy: "manual", files: [] });
                  close();
                } else scope();
              }}
            >
              <span className="ai-mode-copy">
                <span className="ai-mode-option-label">
                  {["由我确认", "帮我批准", "完全访问 · 尚未开放"][i]}
                </span>
                {
                  [
                    "逐次预览写入，逐条确认命令",
                    available
                      ? "审核所选文件的小改动，可另选隔离测试审核"
                      : "请先打开项目并选择可用模型",
                    "终端自动执行尚未开放",
                  ][i]
                }
              </span>
              {value.policy === key && <McIcons.Check className="ai-mode-option-check" size={15} />}
            </button>
          ))}
        </div>
      )}
      {panel === "scope" && (
        <div
          role="dialog"
          aria-label="本次审核范围"
          className="ai-mode-menu permission-popup permission-scope"
        >
          <strong tabIndex={-1} className="permission-title">
            帮我批准 · 本次审核范围
          </strong>
          <div className="permission-account">{account}</div>
          <div>
            文件和测试共用每任务 {REVIEW_LIMIT}{" "}
            次独立审核，可能额外计费。文件审核发送本次要求、相对路径和变更行，不附历史或图片。
          </div>
          <div>此选择限当前对话和项目。文件每次重选，命令始终由你确认。</div>
          <div className="permission-files">
            允许自动写入的小改动 · {files.length}/{FILE_LIMIT}
            {options.map((file) => (
              <label key={file}>
                <input
                  type="checkbox"
                  checked={files.includes(file)}
                  disabled={files.length >= FILE_LIMIT && !files.includes(file)}
                  onChange={(e) =>
                    setFiles(e.target.checked ? [...files, file] : files.filter((f) => f !== file))
                  }
                />
                {file}
              </label>
            ))}
            {!options.length && <div>打开或引用已有源码、测试文件后可勾选。</div>}
          </div>
          {conflict ? (
            <div role="status" className="permission-account">
              {choice}不能同时授权写入。退出{choice}后保留已选测试和审核建议，仍由你点击启动。
            </div>
          ) : (
            !files.length && <div>未选文件，所有写入仍需你确认。</div>
          )}
          <div className="permission-actions">
            <button type="button" className="permission-button" onClick={close}>
              {conflict ? "保留" + choice : "取消"}
            </button>
            <button
              type="button"
              className="permission-button permission-ok"
              onClick={() => {
                change({
                  policy: "review",
                  files: selectedFiles,
                  test:
                    conflict && value.test
                      ? { ...value.test, rehearsal: false, autoRun: false }
                      : value.test,
                });
                close();
              }}
            >
              {conflict ? "退出" + choice + "并确认范围" : automatic ? "确认范围" : "同意并启用"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
