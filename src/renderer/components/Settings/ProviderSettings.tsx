import React, { useEffect, useRef, useState } from "react";
import { getModel } from "@shared/models/catalog";
import {
  TYPES,
  initialProvider,
  normalizeUrl,
  familyFor,
  type ProviderDraft,
  type ProviderView,
} from "@shared/models/providers";
import { useProviderStore } from "../../stores/useProviderStore";
import { McIcons } from "../McIcons";
import "./ProviderSettings.css";

export function ProviderSummary({ open }: { open: () => void }): React.ReactElement {
  const { rows, options, error } = useProviderStore();
  return (
    <div className="settings-item">
      <div className="settings-item-head">
        <span className="settings-item-label">供应商</span>
        <button className="mc-button" onClick={open}>
          管理供应商
        </button>
      </div>
      <div className="settings-item-desc">
        {error ||
          (rows.length
            ? rows.filter((p) => p.enabled).length + " 家已启用 · " + options.length + " 个模型选项"
            : "添加官方 API Key 或中转站，配置可用的 AI 模型")}
      </div>
    </div>
  );
}

interface Props {
  edit?: ProviderView | "new";
  onEdit: (row?: ProviderView | "new") => void;
  active: boolean;
  onReturn?: () => void;
  position: { last: React.MutableRefObject<string>; top: React.MutableRefObject<number> };
}
export function ProviderSettings({
  edit,
  onEdit,
  active,
  onReturn,
  position,
}: Props): React.ReactElement {
  const { rows, save, remove, error, notice, refresh, loaded } = useProviderStore();
  const [problem, warn] = useState("");
  const [more, menu] = useState("");
  const [busy, setBusy] = useState(false);
  const { last, top } = position;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!edit && list.current) {
      const parent = list.current.parentElement;
      if (parent) parent.scrollTop = top.current;
      (
        document.getElementById("edit-" + last.current) ?? document.getElementById("provider-add")
      )?.focus({ preventScroll: true });
    }
  }, [edit, loaded, last, top]);
  function open(p: ProviderView | "new"): void {
    last.current = p === "new" ? "" : p.id;
    top.current = list.current?.parentElement?.scrollTop ?? 0;
    menu("");
    warn("");
    onEdit(p);
  }
  async function change(row: ProviderView, deleting = false): Promise<void> {
    if (deleting && !window.confirm("删除“" + row.name + "”及应用保存的 API Key？历史对话会保留。"))
      return;
    setBusy(true);
    menu("");
    warn(await (deleting ? remove(row.id) : save({ ...row, enabled: !row.enabled })));
    setBusy(false);
  }
  if (edit)
    return (
      <ProviderDetails
        key={edit === "new" ? "new" : edit.id}
        active={active}
        existing={edit === "new" ? undefined : edit}
        done={() => onEdit()}
      />
    );
  if (error)
    return (
      <div role="alert">
        {error}{" "}
        <button className="mc-button" onClick={() => void refresh()}>
          重试
        </button>
      </div>
    );
  if (!loaded) return <div role="status">正在读取供应商…</div>;
  return (
    <div ref={list} className="provider-list">
      <div className="provider-line">
        <h2>供应商</h2>
        <button
          id="provider-add"
          className="mc-button mc-button--primary"
          onClick={() => open("new")}
        >
          <McIcons.Plus size={14} />
          添加供应商
        </button>
      </div>
      {onReturn && (
        <button className="provider-link" onClick={onReturn}>
          返回对话 <McIcons.ChevronRight size={14} />
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
      {problem && <p role="alert">{problem}</p>}
      {!rows.length && <p>添加官方 API Key 或中转站后，就能在 AI 面板里选择模型。</p>}
      {rows.map((p) => (
        <div className="settings-item" key={p.id}>
          <div className="provider-line">
            <strong title={p.name}>{p.name}</strong>
            <button
              type="button"
              className="mc-switch"
              role="switch"
              aria-label={p.name}
              aria-checked={p.enabled}
              disabled={busy || p.readOnly || !p.models.some((m) => m.enabled)}
              onClick={() => void change(p)}
            />
          </div>
          <div className="provider-line">
            <span title={p.baseUrl}>
              {p.kind === "relay"
                ? (p.format === "anthropic" ? "Anthropic" : "OpenAI") +
                  " 格式 · " +
                  new URL(p.baseUrl).host
                : "官方"}{" "}
              · {p.last4 ? "Key …" + p.last4 : "Key 已设置"} ·{" "}
              {p.models.filter((m) => m.enabled).length} 个模型 · {p.enabled ? "已启用" : "已停用"}
            </span>
            {p.readOnly ? (
              <span>来自 .env · 只读</span>
            ) : (
              <div className="provider-actions">
                <button className="mc-filter" id={"edit-" + p.id} onClick={() => open(p)}>
                  编辑
                </button>
                <button
                  className="mc-filter"
                  aria-label={p.name + " 更多操作"}
                  aria-expanded={more === p.id}
                  onClick={() => menu(more === p.id ? "" : p.id)}
                >
                  •••
                </button>
                {more === p.id && (
                  <button
                    className="mc-button mc-button--danger"
                    disabled={busy}
                    onClick={() => void change(p, true)}
                  >
                    删除
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function ProviderDetails({
  existing,
  done,
  active,
}: {
  existing?: ProviderView;
  done: () => void;
  active: boolean;
}): React.ReactElement {
  const [draft, set] = useState<ProviderDraft>(() => existing ?? initialProvider("anthropic"));
  const [dirty, mark] = useState(false);
  const [query, filter] = useState("");
  const [custom, write] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [message, report] = useState("");
  const generation = useRef(0);
  const relay = draft.kind === "relay";
  const base = normalizeUrl(draft.baseUrl, draft.format);
  const changed = existing && (existing.baseUrl !== base || existing.format !== draft.format);
  const rows = useProviderStore((s) => s.rows);
  const [addressTouched, touchAddress] = useState(false);
  const addressProblem =
    !base && (addressTouched || !!draft.baseUrl.trim())
      ? !draft.baseUrl.trim()
        ? "请填写 API 地址"
        : /^http:\/\//i.test(draft.baseUrl.trim())
          ? "远程地址必须使用 HTTPS，仅本机允许 HTTP"
          : "请填写有效的 HTTPS 地址，不能带账号、查询参数或片段"
      : "";
  const needsKey = (!existing || changed) && !draft.apiKey?.trim();
  const hasDuplicate = rows.some((p) => p.id !== draft.id && p.name === draft.name.trim());
  const nameProblem =
    !draft.name.trim() || /[【】\r\n]/.test(draft.name)
      ? "请填写有效的供应商名称"
      : hasDuplicate
        ? "名称已使用，请为这个账号取一个不同的名称"
        : "";
  const invalid = !base || !!needsKey || !!nameProblem;

  const count = draft.models.filter((m) => m.enabled).length;
  useEffect(() => {
    if (!active) {
      generation.current++;
      wait(false);
      set((prev) => (prev.apiKey ? { ...prev, apiKey: "" } : prev));
      if (draft.apiKey) report("已清空未提交的密钥，如需更换请重新填写");
    }
  }, [active, draft.apiKey]);
  function update(fields: Partial<ProviderDraft>): void {
    mark(true);
    warn("");
    report("");
    set({ ...draft, ...fields });
  }
  function leave(): void {
    if (!dirty || window.confirm("放弃尚未保存的供应商修改？")) done();
  }
  async function perform(action: "save" | "test" | "fetch"): Promise<void> {
    if (invalid || busy) return;
    const current = ++generation.current;
    wait(true);
    warn("");
    report("");
    try {
      if (action === "save") {
        const reason = await useProviderStore.getState().save(draft);
        if (reason) warn(reason);
        else done();
        return;
      }
      const result = await window.mindcode.providers.models(draft);
      if (current !== generation.current) return;
      if (!result.data) return warn(result.error ?? "连接失败");
      if (action === "test") return report("模型列表可访问，未验证对话权限");
      const known = new Set(draft.models.map((m) => m.id));
      const added = result.data
        .filter((id) => !known.has(id))
        .map((id) => ({ id, enabled: false }));
      if (added.length) update({ models: [...draft.models, ...added] });
      filter("");
      report(
        result.data.length
          ? "找到 " +
              result.data.length +
              " 个模型，新增 " +
              added.length +
              " 个，请勾选要使用的模型"
          : "没有匹配的模型，可手动添加",
      );
    } catch {
      warn("请求失败，请重试");
    } finally {
      if (current === generation.current) wait(false);
    }
  }
  function add(): void {
    const id = custom.trim();
    if (!familyFor(id))
      return warn("请填写以 claude-、gpt-、deepseek- 或 gemini- 开头的有效模型 ID");
    if (draft.models.some((m) => m.id === id)) return warn("该模型已在列表中");
    update({ models: [{ id, enabled: true }, ...draft.models] });
    filter("");
    write("");
  }
  return (
    <div
      className="provider-detail"
      data-provider-dirty={dirty}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) leave();
      }}
    >
      <header>
        <button className="provider-link" disabled={busy} onClick={leave}>
          <McIcons.ChevronLeft size={14} />
          供应商
        </button>
        <h2>{existing ? "编辑供应商" : "添加供应商"}</h2>
      </header>
      <fieldset disabled={busy}>
        {existing && !existing.enabled && (
          <label>
            启用供应商
            <button
              className="mc-switch"
              role="switch"
              aria-checked={draft.enabled}
              onClick={() => update({ enabled: !draft.enabled })}
            />
          </label>
        )}
        <label>
          供应商类型
          <select
            value={draft.kind}
            disabled={!!existing}
            onChange={(e) => {
              const next = initialProvider(e.target.value as ProviderDraft["kind"]);
              if (draft.name !== TYPES[draft.kind]) next.name = draft.name;
              touchAddress(false);
              update({ ...next, apiKey: "" });
              filter("");
              write("");
            }}
          >
            {(Object.keys(TYPES) as ProviderDraft["kind"][]).map((key) => (
              <option key={key} value={key}>
                {TYPES[key]}
              </option>
            ))}
          </select>
        </label>
        <label>
          名称
          <input
            type="text"
            autoFocus
            aria-invalid={!!nameProblem}
            aria-describedby={nameProblem ? "provider-name-error" : undefined}
            value={draft.name}
            maxLength={60}
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        {nameProblem && (
          <span role="alert" id="provider-name-error" className="provider-field-help">
            {nameProblem}
          </span>
        )}
        {relay && (
          <label>
            接口格式
            <select
              value={draft.format}
              onChange={(e) =>
                update({ format: e.target.value as ProviderDraft["format"], apiKey: "" })
              }
            >
              <option value="anthropic">Anthropic 格式</option>
              <option value="openai">OpenAI 格式</option>
            </select>
          </label>
        )}
        {relay ? (
          <>
            <label>
              API 地址
              <input
                type="text"
                placeholder="https://relay.example.com"
                value={draft.baseUrl}
                aria-invalid={!!addressProblem}
                aria-describedby="provider-address-help"
                onBlur={() => touchAddress(true)}
                onChange={(e) => update({ baseUrl: e.target.value, apiKey: "" })}
              />
            </label>
            <span
              id="provider-address-help"
              className="provider-field-help"
              role={addressProblem ? "alert" : undefined}
            >
              {addressProblem ||
                (base
                  ? "请求地址 " +
                    base +
                    (draft.format === "anthropic" ? "/v1/messages" : "/chat/completions") +
                    (draft.format === "openai"
                      ? "。GPT 和 DeepSeek 使用工具时还需要 /responses"
                      : "")
                  : "仅本机可使用 HTTP，请按服务商说明填写基础地址")}
            </span>
          </>
        ) : (
          <div className="provider-fixed">
            <span>API 地址</span>
            <span>
              {draft.baseUrl} <small>官方固定地址</small>
            </span>
          </div>
        )}
        <label>
          API Key
          <input
            type="password"
            aria-required={!!changed || !existing}
            aria-describedby={changed && needsKey && base ? "provider-key-help" : undefined}
            autoComplete="off"
            placeholder={
              existing && !changed
                ? "留空保留已保存的 Key" + (existing.last4 ? " …" + existing.last4 : "")
                : changed
                  ? "地址或格式已更改，请重填 Key"
                  : "输入 API Key"
            }
            value={draft.apiKey ?? ""}
            onChange={(e) => update({ apiKey: e.target.value })}
          />
        </label>
        {changed && needsKey && base && (
          <span id="provider-key-help" className="provider-field-help">
            地址或格式已更改，请重新填写 API Key。
          </span>
        )}
        <div className="provider-line">
          <strong>模型 · 已选 {count}</strong>
          {relay && (
            <button className="mc-button" disabled={invalid} onClick={() => void perform("fetch")}>
              获取模型列表
            </button>
          )}
        </div>
        {relay && (
          <div className="provider-line">
            <input
              type="text"
              aria-label="模型 ID"
              placeholder="手动输入模型 ID"
              value={custom}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) add();
              }}
            />
            <button className="mc-button" onClick={add}>
              添加模型
            </button>
          </div>
        )}
        {draft.models.length > 6 && (
          <input
            type="search"
            placeholder="搜索模型"
            aria-label="搜索模型"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
        )}
        {!count && <span className="provider-help">未选择模型时将保存为停用状态。</span>}
        <div className="provider-models">
          {draft.models.map((m, i) => {
            const label = getModel(m.id)?.label ?? m.id;
            if (
              draft.models.length > 6 &&
              !(label + " " + m.id).toLowerCase().includes(query.toLowerCase())
            )
              return null;
            return (
              <div key={m.id} className="provider-line">
                <label title={m.id}>
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    onChange={() =>
                      update({
                        models: draft.models.map((v, j) =>
                          i === j ? { ...v, enabled: !v.enabled } : v,
                        ),
                      })
                    }
                  />
                  {label}
                </label>
                {relay && (
                  <button
                    aria-label={"移除 " + m.id}
                    className="mc-filter"
                    onClick={() => update({ models: draft.models.filter((v) => v !== m) })}
                  >
                    移除
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
      <footer>
        {(busy || message || error) && (
          <p role={error ? "alert" : "status"}>{busy ? "正在处理…" : error || message}</p>
        )}
        <div className="provider-line">
          <button
            className="mc-button"
            disabled={busy || invalid}
            onClick={() => void perform("test")}
          >
            测试模型列表
          </button>
          <div className="provider-actions">
            <button className="mc-button" disabled={busy} onClick={leave}>
              取消
            </button>
            <button
              className="mc-button mc-button--primary"
              disabled={busy || invalid}
              onClick={() => void perform("save")}
            >
              保存
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
