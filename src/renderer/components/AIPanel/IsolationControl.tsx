import React, { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { useFileStore } from "../../stores/useFileStore";
import { resolveWorkspacePath, splitPath } from "../../utils/paths";
import {
  validTestPath,
  type TestScope,
  type TestResult,
  type ApprovalLog,
} from "../../../shared/agentPermissions";
import { ApprovalSession, dirtyInputs } from "../../services/approvalSession";
import { McIcons } from "../McIcons";
import "./IsolationControl.css";
import { useTrial } from "../../services/useTrial";

interface Props {
  root: string;
  mode: "agent" | "debug";
  target: string;
  account: string;
  conversation: string;
  automatic: boolean;
  candidates: string[];
  selected?: TestScope;
  retryPath?: string;
  select: (next?: TestScope) => void;
  transfer: boolean;
  hasWrites: boolean;
}
const label = (test: TestScope): string =>
  test.path.endsWith(".ts") ? "Vitest 3.2.4" : "Node 22.24";
function Scope({ test }: { test: TestScope }): React.JSX.Element {
  return (
    <div className="iso-scope">
      <strong>
        {label(test)} · {test.files.length} 个文件 · {test.bytes.toLocaleString()} B
      </strong>
      {test.files.map((name) => (
        <code key={name}>{name}</code>
      ))}
    </div>
  );
}
function Progress({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <span className="iso-progress">
      <span aria-hidden="true" />
      {children}
    </span>
  );
}
export function TestSummary({
  result: r,
  direct = false,
}: {
  result: TestResult;
  direct?: boolean;
}): React.JSX.Element {
  const description = {
    passed: "测试通过",
    failed: "测试失败",
    empty: "未收集到用例",
    skipped: "存在未执行的用例",
    invalid: "无法解析测试报告",
    cancelled: "测试已停止",
    limit: "输出超限",
    timeout: "测试超时",
    unavailable: "环境不可用",
    unknown: "执行结果未知",
  }[r.outcome];
  const ok = r.outcome === "passed" && r.cleaned && !r.stale;
  const counted = ["passed", "failed", "skipped", "empty"].includes(r.outcome);
  return (
    <div role="status" className="iso-summary" data-ok={ok}>
      <strong>
        {r.stale ? "结果已失效（对应旧版本）" : !r.cleaned ? "未能确认清理" : description}
      </strong>
      {r.stale && <span>运行期间输入已变化，请重新选择。</span>}
      <span className={r.stale ? "iso-old" : undefined}>
        {r.stale && "旧版本 · "}
        {counted && (
          <>
            {r.total} 项 · {r.passed} 通过 · {r.failed} 失败 ·{" "}
          </>
        )}
        {(r.elapsedMs / 1000).toFixed(2)} s{r.code !== null ? " · 退出码 " + r.code : ""}
      </span>
      {r.outcome === "failed" && !r.stale && (
        <span>
          {r.failed
            ? "有用例未通过，请检查测试中的断言和输入。"
            : "测试进程异常退出，未取得具体失败原因。"}
        </span>
      )}
      {r.outcome === "invalid" && <span>请检查测试是否独立运行、是否依赖项目配置。</span>}
      {r.outcome === "empty" && <span>请检查文件中是否声明了测试用例。</span>}
      {r.outcome === "skipped" && <span>部分用例未执行，不能确认全部通过。</span>}
      <span>{r.cleaned ? "副本已清理" : "请检查残留实例"} · 未回写项目</span>
      {!ok && !r.stale && r.outcome !== "cancelled" && (
        <span className="iso-note">
          {direct
            ? "仅显示结果摘要，未请求模型，未保存原始日志。"
            : "仅回传结果摘要，不回传原始日志。"}
        </span>
      )}
    </div>
  );
}
export function TestTrail({
  entry,
  status,
}: {
  entry: ApprovalLog;
  status: string;
}): React.JSX.Element {
  const scope = entry.test!;
  const waiting = status === "pending" && entry.decision === "manual";
  const denied = entry.decision === "denied";
  const manual = entry.advice === "manual" && scope.review;
  const cancelled = entry.decision === "cancelled";
  const header =
    entry.decision === "reviewing"
      ? "正在核对"
      : denied
        ? "审核拒绝 · 未启动"
        : cancelled
          ? entry.expired
            ? "授权已结束"
            : "已中断"
          : entry.automatic
            ? entry.testResult
              ? "自动审批通过"
              : "审核通过"
            : entry.advice === "approved"
              ? "建议运行"
              : manual
                ? waiting
                  ? "需要你确认"
                  : "转为人工判断"
                : "人工确认";
  return (
    <div className="iso-record" role="status">
      <strong>隔离测试 · Linux ARM64</strong>
      <div
        className="iso-verdict"
        data-tone={denied ? "deny" : manual && !cancelled ? "ask" : "normal"}
      >
        {denied ? (
          <McIcons.ErrorCircle size={15} />
        ) : manual && !cancelled ? (
          <McIcons.Warning size={15} />
        ) : null}
        {header}
      </div>
      <span>{entry.reason.replace(/，需人工判断$/, "")}</span>
      {scope.autoRun && !cancelled && (
        <span className="iso-auto">
          {denied
            ? "自动申请被拒绝 · 未启动"
            : entry.automatic
              ? entry.testResult
                ? entry.testResult.launched === false
                  ? "已收回 · 未启动"
                  : "本条已自动运行一次"
                : "已授权本次自动运行"
              : manual
                ? "未自动启动 · 转人工"
                : "本条已授权 · 仅审核通过后自动启动"}
        </span>
      )}
      {entry.rehearsalResult && !cancelled && (
        <span className="iso-rehearsal">
          审批演练 ·{" "}
          {entry.rehearsalResult === "eligible"
            ? waiting
              ? "演练通过，等待你点击启动"
              : "演练通过"
            : entry.rehearsalResult === "denied"
              ? "不予放行"
              : "转人工"}{" "}
          {waiting && entry.rehearsalResult === "eligible" ? "" : "· 未自动启动"}
        </span>
      )}
      {scope.review && entry.decision !== "reviewing" && (!cancelled || entry.reviews > 0) && (
        <span>
          本任务已审核 {entry.reviews} 次{waiting ? " · 尚未启动" : ""}
        </span>
      )}
      {waiting ? <Scope test={scope} /> : <code>{scope.path}</code>}
      {entry.testResult ? (
        <>
          {!entry.automatic && entry.testResult.launched !== false && <span>由你启动</span>}
          <TestSummary result={entry.testResult} />
        </>
      ) : (
        status === "running" && (
          <Progress>
            {entry.testStage === "cleaning"
              ? "正在清理副本…"
              : entry.stopping
                ? "正在停止隔离测试…"
                : entry.testStage === "running"
                  ? "正在运行隔离测试…"
                  : "正在准备只读副本…"}
          </Progress>
        )
      )}
    </div>
  );
}

export function IsolationControl({
  root,
  mode,
  target,
  account,
  automatic,
  conversation,
  candidates,
  selected,
  retryPath,
  select,
  transfer,
  hasWrites,
}: Props): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const session = useRef<ApprovalSession | undefined>(undefined);
  const generation = useRef(0);
  const [file, setFile] = useState("");
  const [scope, setScope] = useState<TestScope>();
  const [advice, setAdvice] = useState(false);
  const [rehearsal, setRehearsal] = useState(false);
  const [autoRun, setAutoRun] = useState(false);
  const trial = useTrial();
  useEffect(() => {
    if (trial && !trial.enabled) {
      setAutoRun(false);
      if (selected?.autoRun) select();
    }
  }, [trial, selected?.autoRun, select]);
  const [busy, setBusy] = useState<
    "checking" | "preparing" | "running" | "stopping" | "cleaning"
  >();
  const done = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const invalid = !!file.trim() && !validTestPath(file.trim());
  const canPreview = !!file.trim() && !invalid && !busy;
  const canRehearse =
    automatic &&
    advice &&
    !transfer &&
    !hasWrites &&
    scope?.files.length === 1 &&
    !scope.path.endsWith(".ts");
  const direct = !transfer && !advice;
  const [result, setResult] = useState<TestResult>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!busy && result) done.current?.focus();
    if (busy === "stopping" || busy === "cleaning") statusRef.current?.focus();
  }, [busy, result]);
  function reselect(): void {
    generation.current++;
    setError("");
    setScope(undefined);
    setAdvice(false);
    setRehearsal(false);
    setAutoRun(false);
    setResult(undefined);
    select();
    requestAnimationFrame(() =>
      dialog.current?.querySelector<HTMLInputElement>("#iso-target")?.focus(),
    );
  }
  async function showFile(): Promise<void> {
    if (!scope || useFileStore.getState().workspaceRoot !== root) return;
    const full = resolveWorkspacePath(scope.path, root);
    close();
    await useFileStore.getState().openFileByPath(full, splitPath(full).name);
    if (useFileStore.getState().getActiveFile()?.path === full)
      window.dispatchEvent(new Event("mindcode:reveal-test"));
  }
  const options = [
    ...new Set(
      candidates
        .map((p) => (p.startsWith(root + "/") ? p.slice(root.length + 1) : p))
        .filter((p) => /\.test\.(?:[cm]?js|ts)$/.test(p)),
    ),
  ];
  useEffect(
    () => () => {
      generation.current++;
      session.current?.cancel();
    },
    [],
  );
  function close(): void {
    if (session.current) return;
    generation.current++;
    dialog.current?.close();
    trigger.current?.focus();
  }
  function open(): void {
    setFile(selected?.path ?? retryPath ?? options[0] ?? "");
    setError("");
    setScope(undefined);
    setAdvice(automatic && !!selected?.review);
    setRehearsal(!!selected?.rehearsal);
    setAutoRun(!!selected?.autoRun && !!trial?.enabled);
    setResult(undefined);
    setBusy(undefined);
    dialog.current?.showModal();
  }
  async function preview(): Promise<void> {
    if (!canPreview) return;
    const id = ++generation.current;
    setBusy("checking");
    setError("");
    setResult(undefined);
    try {
      const { test, error } = await window.mindcode.agentApproval({
        kind: "previewTest",
        path: file.trim(),
        root,
      });
      if (generation.current !== id) return;
      if (!test) setError(error || "无法核对隔离环境");
      else if (dirtyInputs(root, test.files)) setError("请先保存输入文件，再重新核对。");
      else setScope(test);
    } catch {
      if (generation.current === id) setError("无法核对隔离环境");
    } finally {
      if (generation.current === id) setBusy(undefined);
    }
  }
  async function run(): Promise<void> {
    if (!scope || session.current || busy || result) return;
    const id = ++generation.current;
    const task = new ApprovalSession({
      conversation,
      message: crypto.randomUUID(),
      root,
      mode,
      target,
      policy: "manual",
      files: [],
      test: { ...scope, review: false, rehearsal: false, autoRun: false },
      intent: "仅手动运行已选隔离测试",
    });
    session.current = task;
    setBusy("preparing");
    setError("");
    try {
      const response = await task.perform(
        { id: crypto.randomUUID(), name: "isolated_test", args: {}, status: "pending" },
        async () => true,
        (entry) => {
          if (id !== generation.current) return;
          if (entry.testStage)
            setBusy((current) =>
              current === "stopping" && entry.testStage === "running" ? current : entry.testStage,
            );
          if (entry.testResult) setResult(entry.testResult);
        },
        () => {},
      );
      if (id === generation.current && !response.data) setError(response.error || "未启动测试");
    } catch {
      setError("未能核对执行结果，请检查环境");
    } finally {
      task.cancel();
      session.current = undefined;
      if (id === generation.current) {
        setBusy(undefined);
        select();
      }
    }
  }
  function stop(): void {
    if (busy !== "running" && busy !== "preparing") return;
    setBusy("stopping");
    session.current?.cancel();
  }
  return (
    <>
      <button
        type="button"
        ref={trigger}
        aria-haspopup="dialog"
        className="permission-button iso-trigger"
        onClick={open}
      >
        <McIcons.Check size={13} />
        {selected ? "已选隔离测试" : retryPath ? "重新选择测试" : "隔离测试"}
      </button>
      {selected && (
        <span className="iso-selected">
          <code title={selected.path}>{selected.path}</code>
          {selected.autoRun && <span className="iso-auto">本条自动 1 次</span>}
          {selected.rehearsal && <span className="iso-rehearsal">仅本条演练</span>}
          <button type="button" className="permission-link" onClick={() => select()}>
            移除
          </button>
        </span>
      )}
      {createPortal(
        <dialog
          ref={dialog}
          className="iso-dialog"
          aria-labelledby="iso-title"
          onCancel={(e) => {
            e.preventDefault();
            if (!session.current) close();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Tab" && session.current) {
              e.preventDefault();
              if (busy === "running" || busy === "preparing")
                dialog.current?.querySelector<HTMLButtonElement>("footer button")?.focus();
              else statusRef.current?.focus();
            }
          }}
        >
          <header>
            <div>
              <span className="iso-platform">Linux ARM64 · 一次性虚拟机</span>
              <h2 id="iso-title">隔离测试</h2>
            </div>
            {!busy && (
              <button
                type="button"
                aria-label="关闭隔离测试"
                className="permission-button"
                onClick={close}
              >
                <McIcons.Close size={16} />
              </button>
            )}
          </header>
          <div className="iso-boundary">只读副本 · 无网络 · 不回写项目</div>
          {!scope ? (
            <>
              <label htmlFor="iso-target">测试文件 · 项目相对路径</label>
              <input
                id="iso-target"
                aria-invalid={invalid}
                aria-describedby={invalid ? "iso-path-error" : "iso-path-hint"}
                list="iso-options"
                value={file}
                placeholder="例如 tests/math.test.mjs"
                onChange={(e) => {
                  generation.current++;
                  setBusy(undefined);
                  setAdvice(false);
                  setRehearsal(false);
                  setAutoRun(false);
                  setFile(e.target.value);
                  setError("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault();
                    if (canPreview && !e.repeat) void preview();
                  }
                }}
              />
              <datalist id="iso-options">
                {options.map((p) => (
                  <option value={p} key={p} />
                ))}
              </datalist>
              {invalid && (
                <div id="iso-path-error" role="alert">
                  请选择项目内的 .test.js、.test.cjs、.test.mjs 或 .test.ts
                  普通文件，不可使用绝对路径或上级目录。
                </div>
              )}
              <p id="iso-path-hint">
                支持独立的 Node 测试（.test.js、.test.mjs、.test.cjs）和 Vitest
                测试（.test.ts）。仅复制清单中的已保存文件，不加载项目配置或安装依赖。
              </p>
            </>
          ) : (
            <>
              <Scope test={scope} />
              <div>
                2 个虚拟 CPU · 2 GiB 内存 · 临时空间 256 MiB
                <br />
                运行最多 60 秒 · 输出上限 1 MiB
              </div>
              {!result && !busy && !error && (
                <>
                  <p>
                    {direct && "直接运行仅在此显示结果，不请求模型。"}
                    {transfer ? "交接后" : "用于下一条时"}，{mode === "agent" ? "Agent" : "Debug"}{" "}
                    只能申请一次测试。
                    {autoRun ? "审核通过即启动，无需再点击。" : "仍需你点击启动。"}
                    仅回传结果摘要，不回传日志。
                  </p>
                  {automatic && (
                    <div className="iso-options">
                      <label className="iso-advice">
                        <input
                          type="checkbox"
                          checked={advice}
                          onChange={(e) => {
                            setAdvice(e.target.checked);
                            setRehearsal(false);
                            setAutoRun(false);
                          }}
                        />
                        <span>
                          对话申请测试时，请当前模型给审核建议
                          <small>{account} · 可能额外计费</small>
                          <small>发送任务要求、相对路径和运行限制。与文件共用 5 次审核额度。</small>
                        </span>
                      </label>
                      {canRehearse ? (
                        <div className="iso-methods" role="radiogroup" aria-label="审核后如何启动">
                          <label className="iso-advice">
                            <input
                              type="radio"
                              name="iso-start"
                              checked={!rehearsal && !autoRun}
                              onChange={() => {
                                setAutoRun(false);
                                setRehearsal(false);
                              }}
                            />
                            <span>仅给建议，由我启动</span>
                          </label>
                          <label className="iso-advice">
                            <input
                              type="radio"
                              name="iso-start"
                              checked={rehearsal}
                              onChange={() => {
                                setAutoRun(false);
                                setRehearsal(true);
                              }}
                            />
                            <span>
                              审批演练（不自动启动）
                              {rehearsal && (
                                <small>沿用这次审核，只记录判断，仍由你点击启动。</small>
                              )}
                            </span>
                          </label>
                          {trial?.available && (
                            <label className="iso-advice">
                              <input
                                type="radio"
                                name="iso-start"
                                disabled={!trial.enabled}
                                checked={autoRun}
                                onChange={() => {
                                  setRehearsal(false);
                                  setAutoRun(true);
                                }}
                              />
                              <span>
                                审核通过后自动运行一次
                                <small>
                                  {trial.enabled
                                    ? "仅本条文字任务。发送前确认，5 分钟内有效，不额外增加审核。"
                                    : "请在「设置 → AI 权限」开启本机试用。"}
                                </small>
                              </span>
                            </label>
                          )}
                        </div>
                      ) : (
                        advice && (
                          <span className="iso-note">
                            {transfer
                              ? "交接不带演练或自动授权。"
                              : hasWrites
                                ? "已选文件修改，不能同时演练或自动运行。"
                                : "演练和自动运行仅支持独立 Node 测试。"}
                          </span>
                        )
                      )}
                    </div>
                  )}
                </>
              )}
              {result && !busy && <TestSummary result={result} direct />}
            </>
          )}
          {error && <div role="alert">{error}</div>}
          {busy && (
            <div role="status" tabIndex={-1} ref={statusRef}>
              <Progress>
                {busy === "checking"
                  ? "正在校验输入和离线环境…"
                  : busy === "preparing"
                    ? "正在准备只读副本…"
                    : busy === "stopping"
                      ? "正在停止隔离测试…"
                      : busy === "cleaning"
                        ? "正在清理副本…"
                        : "正在运行隔离测试…"}
              </Progress>
            </div>
          )}
          <footer>
            {busy && busy !== "checking" ? (
              <button
                className="permission-button"
                disabled={busy !== "running" && busy !== "preparing"}
                onClick={stop}
              >
                {busy === "stopping" ? "正在停止…" : busy === "cleaning" ? "正在清理…" : "停止测试"}
              </button>
            ) : result ? (
              <>
                {result.stale ? (
                  <button className="permission-button" onClick={reselect}>
                    重新选择
                  </button>
                ) : (
                  ["failed", "invalid", "empty", "skipped"].includes(result.outcome) && (
                    <button className="permission-button" onClick={() => void showFile()}>
                      打开测试文件
                    </button>
                  )
                )}
                <button ref={done} className="permission-button permission-ok" onClick={close}>
                  完成
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="permission-button"
                  onClick={scope ? reselect : close}
                >
                  {scope ? "重新选择" : "取消"}
                </button>
                {!scope ? (
                  <button
                    className="permission-button permission-ok"
                    disabled={!canPreview}
                    onClick={() => void preview()}
                  >
                    核对测试范围
                  </button>
                ) : (
                  !error && (
                    <>
                      {direct && (
                        <button className="permission-button" onClick={() => void run()}>
                          直接运行一次
                        </button>
                      )}
                      <button
                        className="permission-button permission-ok"
                        onClick={() => {
                          select({
                            ...scope,
                            review: automatic && advice,
                            rehearsal: canRehearse && rehearsal,
                            autoRun: canRehearse && !!trial?.enabled && autoRun,
                          });
                          close();
                        }}
                      >
                        {transfer ? "用于本次交接" : "用于下一条"}
                      </button>
                    </>
                  )
                )}
              </>
            )}
          </footer>
        </dialog>,
        document.body,
      )}
    </>
  );
}
