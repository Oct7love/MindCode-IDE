/**
 * InlineEditWidget - 编辑器里的行内 AI 编辑（Mod+K）。
 *
 * 写要求 → 生成 → 看差异 → 接受或拒绝。组件只在打开时挂载，每次都是新的一份；
 * 关掉（卸载）时正在进行的请求随之取消。
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { diffLines } from "../utils/lineDiff";
import { isImeKey } from "../utils/keyboard";
import { formatShortcut, getPlatform, type Platform } from "../utils/platform";
import { parseProviderError } from "./AIPanel/replyText";
import { DiffStat, DiffView } from "./diff/DiffView";
import { McIcons } from "./McIcons";
import "./InlineEditWidget.css";

/** 与编辑器边缘至少隔这么多 */
const EDGE = 16;

interface AskCallbacks {
  onToken: (token: string) => void;
  onComplete: (result: string) => void;
  onError: (error: string) => void;
}

interface InlineEditWidgetProps {
  /** 希望出现的位置（相对编辑器）；放不下时往回挪 */
  position: { top: number; left: number };
  selectedCode: string;
  /** 这段代码在文件里从第几行开始 */
  firstLine: number;
  language: string;
  /** 默认取当前平台；测试里显式传入 */
  platform?: Platform;
  onClose: () => void;
  onApply: (newCode: string) => void;
  /** 发出请求，返回取消它的函数 */
  source?: string;
  onAsk: (prompt: string, callbacks: AskCallbacks) => () => void;
}

type Phase =
  | { kind: "input" }
  | { kind: "generating"; text: string }
  | { kind: "failed"; error: string }
  | { kind: "result"; code: string };

function buildPrompt(request: string, code: string, language: string): string {
  return `你是一个专业的代码编辑助手。用户选中了以下 ${language} 代码，并希望你根据指令进行修改。

当前选中的代码：
\`\`\`${language}
${code}
\`\`\`

用户的编辑指令：${request}

请直接输出修改后的代码，不需要任何解释或 markdown 格式。只输出纯代码。`;
}

/**
 * 模型的回答整理成可以写回去的代码：去掉外面的代码块标记，代码自己的缩进要留着。
 * 末尾和选中的那段一致：整行选中时它带着换行，丢了的话下一行会被接到最后一行后面。
 */
function toReplacement(result: string, selected: string): string {
  const fenced = /^\s*```[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(result);
  const code = (fenced ? fenced[1] : result.replace(/^\s*\n/, "")).trimEnd();
  const ending = /(?:\r?\n[ \t]*)+$/.exec(selected)?.[0] ?? "";
  return code && code + ending;
}

export const InlineEditWidget: React.FC<InlineEditWidgetProps> = ({
  position,
  selectedCode,
  firstLine,
  language,
  platform = getPlatform(),
  onClose,
  onApply,
  onAsk,
  source,
}) => {
  const [request, setRequest] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "input" });
  const [place, setPlace] = useState(position);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const acceptRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  /** 结果回来的那一刻焦点是不是还在这里 */
  const attended = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    return () => cancelRef.current?.();
  }, []);

  // 内容多了会变高：每次渲染后按实际大小检查，超出编辑器就往回挪
  useLayoutEffect(() => {
    const root = rootRef.current;
    const area = root?.offsetParent;
    if (!root || !area) return;
    const top = Math.max(
      EDGE,
      Math.min(position.top, area.clientHeight - root.offsetHeight - EDGE),
    );
    const left = Math.max(
      EDGE,
      Math.min(position.left, area.clientWidth - root.offsetWidth - EDGE),
    );
    setPlace((prev) => (prev.top === top && prev.left === left ? prev : { top, left }));
  });

  const code = phase.kind === "result" ? phase.code : null;
  const changes = useMemo(() => {
    if (code === null) return null;
    const lines = diffLines(selectedCode, code);
    return {
      added: lines.filter((l) => l.type === "added").length,
      removed: lines.filter((l) => l.type === "removed").length,
    };
  }, [code, selectedCode]);
  const changed = changes !== null && changes.added + changes.removed > 0;

  // 输入框在结果出来后就没有了，焦点要有地方去，否则键盘操作不了。
  // 但等的时候已经去编辑器里打字的人不能被拽回来：他接着按的空格会变成“接受”
  useEffect(() => {
    if (code !== null && attended.current) (acceptRef.current ?? rootRef.current)?.focus();
  }, [code]);

  const generate = (): void => {
    if (!request.trim() || phase.kind === "generating") return;
    setPhase({ kind: "generating", text: "" });
    cancelRef.current = onAsk(buildPrompt(request.trim(), selectedCode, language), {
      onToken: (token) =>
        setPhase((prev) =>
          prev.kind === "generating" ? { ...prev, text: prev.text + token } : prev,
        ),
      onComplete: (result) => {
        cancelRef.current = null;
        attended.current = rootRef.current?.contains(document.activeElement) ?? false;
        setPhase({ kind: "result", code: toReplacement(result, selectedCode) });
      },
      onError: (error) => {
        cancelRef.current = null;
        setPhase({ kind: "failed", error });
      },
    });
  };

  const accept = (): void => {
    if (code !== null && changed) onApply(code);
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (isImeKey(e)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab" && !e.shiftKey && changed) {
      e.preventDefault();
      accept();
    } else if (e.key === "Tab") {
      const targets = Array.from(
        rootRef.current?.querySelectorAll<HTMLElement>(
          "textarea:not(:disabled),button:not(:disabled)",
        ) ?? [],
      );
      if (!targets.length) return;
      e.preventDefault();
      const current = targets.indexOf(document.activeElement as HTMLElement);
      targets[(current + (e.shiftKey ? -1 : 1) + targets.length) % targets.length].focus();
    }
  };

  const key = (shortcut: string): string => formatShortcut(shortcut, platform);
  const failure = phase.kind === "failed" ? parseProviderError(phase.error) : null;
  const busy = phase.kind === "generating";

  return (
    <div
      ref={rootRef}
      className="inline-edit"
      role="dialog"
      aria-label="行内 AI 编辑"
      tabIndex={-1}
      style={place}
      onKeyDown={onKeyDown}
    >
      <div className="inline-edit-row">
        <McIcons.Sparkle size={14} />
        {phase.kind === "result" ? (
          <p className="inline-edit-request">{request}</p>
        ) : (
          <textarea
            ref={inputRef}
            className="inline-edit-input"
            aria-label="要怎么改"
            placeholder="描述要怎么改"
            rows={1}
            value={request}
            readOnly={busy}
            onChange={(e) => setRequest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || isImeKey(e)) return;
              e.preventDefault();
              generate();
            }}
          />
        )}
        <button
          type="button"
          className="mc-icon-button inline-edit-close"
          title="关闭"
          aria-label="关闭"
          onClick={onClose}
        >
          <McIcons.Close size={13} />
        </button>
      </div>

      {busy && phase.text && <pre className="inline-edit-stream mc-scroll">{phase.text}</pre>}

      {failure && (
        <div className="inline-edit-error" role="alert">
          <McIcons.Warning size={13} />
          <span>
            {failure.reason}
            {failure.source && <span className="inline-edit-source">{failure.source}</span>}
          </span>
        </div>
      )}

      {code !== null && (
        <div className="inline-edit-diff">
          <DiffView before={selectedCode} after={code} firstLine={firstLine} maxHeight={240} />
        </div>
      )}

      {source && !busy && code === null && (
        <div className="inline-edit-source" style={{ overflowWrap: "anywhere" }}>
          Ask · {source}
        </div>
      )}
      <div className="inline-edit-bar">
        <span className="inline-edit-hints">
          {phase.kind === "input" &&
            `${key("Enter")} 生成 · ${key("Shift+Enter")} 换行 · ${key("Escape")} 取消`}
          {busy && `正在生成… · ${key("Escape")} 取消`}
          {changed && changes && <DiffStat {...changes} />}
        </span>
        {phase.kind === "input" && (
          <button
            type="button"
            className="mc-button mc-button--primary"
            disabled={!request.trim()}
            onClick={generate}
          >
            生成
          </button>
        )}
        {phase.kind === "failed" && (
          <button type="button" className="mc-button" onClick={generate}>
            重试
          </button>
        )}
        {code !== null && (
          <button type="button" className="mc-button" onClick={onClose}>
            {changed ? "拒绝" : "关闭"} <span className="inline-edit-key">{key("Escape")}</span>
          </button>
        )}
        {changed && (
          <button
            ref={acceptRef}
            type="button"
            className="mc-button mc-button--primary"
            onClick={accept}
          >
            接受 <span className="inline-edit-key">{key("Tab")}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default InlineEditWidget;
