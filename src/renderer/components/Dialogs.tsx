/**
 * 两个小对话框：输入一个名字（新建、重命名），确认一个操作（删除）。
 * 模态：焦点留在框内，Esc 或点框外取消，关闭后焦点回到原来的地方。
 */
import React, { useEffect, useId, useRef, useState } from "react";
import { isImeKey } from "../utils/keyboard";
import "./Dialogs.css";

interface ShellProps {
  title: string;
  onCancel: () => void;
  children: React.ReactNode;
}

const Shell: React.FC<ShellProps> = ({ title, onCancel, children }) => {
  const titleId = useId();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = boxRef.current?.querySelector<HTMLElement>("[data-autofocus]");
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
    return () => previous?.focus();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (isImeKey(e)) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      onCancel();
      return;
    }
    if (e.key !== "Tab") return;
    const stops = [
      ...(boxRef.current?.querySelectorAll<HTMLElement>("input, button:enabled") ?? []),
    ];
    const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement !== edge) return;
    e.preventDefault();
    (e.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
  };

  return (
    <div
      className="dialog-overlay"
      // 只认按下时就在外面的：从输入框里拖选文字、到外面松手，不能把对话框关掉
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={boxRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        // 点到框里的文字时焦点留在框内，否则会落到 body 上，Esc 和 Tab 都失灵
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
};

interface InputDialogProps {
  isOpen: boolean;
  title: string;
  placeholder: string;
  defaultValue?: string;
  confirmText?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

const InputForm: React.FC<Omit<InputDialogProps, "isOpen">> = ({
  title,
  placeholder,
  defaultValue = "",
  confirmText = "确定",
  onConfirm,
  onCancel,
}) => {
  const [value, setValue] = useState(defaultValue);
  /** 提交后要等文件操作完成才关闭，这期间再按不能重复提交 */
  const submitted = useRef(false);
  const name = value.trim();

  const submit = (): void => {
    if (!name || submitted.current) return;
    submitted.current = true;
    onConfirm(name);
  };

  return (
    <Shell title={title} onCancel={onCancel}>
      <input
        type="text"
        className="dialog-input"
        data-autofocus
        aria-label={title}
        placeholder={placeholder}
        value={value}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !isImeKey(e)) submit();
        }}
      />
      <div className="dialog-actions">
        <button type="button" className="mc-button" onClick={onCancel}>
          取消
        </button>
        <button
          type="button"
          className="mc-button mc-button--primary"
          disabled={!name}
          onClick={submit}
        >
          {confirmText}
        </button>
      </div>
    </Shell>
  );
};

/** 每次打开都是新的一份：上次输入的内容不留下来 */
export const InputDialog: React.FC<InputDialogProps> = ({ isOpen, ...props }) =>
  isOpen ? <InputForm {...props} /> : null;

/** 确认文字里代表对象名字的位置 */
const SUBJECT = "{subject}";

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  /** 其中的 {subject} 换成 subject，用行内代码样式显示 */
  message: string;
  subject?: string;
  confirmText?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const ConfirmBox: React.FC<Omit<ConfirmDialogProps, "isOpen">> = ({
  title,
  message,
  subject,
  confirmText = "确定",
  danger = false,
  onConfirm,
  onCancel,
}) => {
  /** 点了之后要等操作完成才关闭，这期间再点不能重复执行 */
  const submitted = useRef(false);
  const submit = (): void => {
    if (submitted.current) return;
    submitted.current = true;
    onConfirm();
  };
  const at = subject === undefined ? -1 : message.indexOf(SUBJECT);
  return (
    <Shell title={title} onCancel={onCancel}>
      <p className="dialog-message">
        {at < 0 ? (
          message
        ) : (
          <>
            {message.slice(0, at)}
            <code>{subject}</code>
            {message.slice(at + SUBJECT.length)}
          </>
        )}
      </p>
      <div className="dialog-actions">
        <button type="button" className="mc-button" data-autofocus onClick={onCancel}>
          取消
        </button>
        <button
          type="button"
          className={`mc-button ${danger ? "mc-button--danger" : "mc-button--primary"}`}
          onClick={submit}
        >
          {confirmText}
        </button>
      </div>
    </Shell>
  );
};

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({ isOpen, ...props }) =>
  isOpen ? <ConfirmBox {...props} /> : null;
