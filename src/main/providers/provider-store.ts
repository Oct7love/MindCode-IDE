import { randomUUID } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from "fs";
import { join } from "path";
import {
  defaultFormat,
  familyFor,
  initialProvider,
  normalizeUrl,
  OFFICIAL,
  OFFICIAL_FAMILY,
  providerOptions,
  type ProviderConfig,
  type ProviderView,
  type ProviderDraft,
  type ModelOption,
} from "../../shared/models/providers";
import { familyOf, PREVIOUS_MODELS } from "../../shared/models/catalog";
import type { AIConfig } from "../../core/ai/config";

interface Vault {
  isEncryptionAvailable(): boolean;
  encryptString(s: string): Buffer;
  decryptString(b: Buffer): string;
  getSelectedStorageBackend?(): string;
}
interface Saved extends ProviderView {
  secret: string;
}
interface State {
  rows: Saved[];
  imported: boolean;
}
export class ConfigError extends Error {}
const changed = "供应商配置已变更，请重新选择模型";
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new ConfigError(reason);
}
function config(d: ProviderDraft): ProviderConfig {
  const { kind, format } = d;
  check(
    (format === "openai" || format === "anthropic") &&
      (kind === "relay" ||
        (typeof kind === "string" &&
          Object.hasOwn(OFFICIAL, kind) &&
          defaultFormat(kind) === format)),
    "请选择正确的接口格式",
  );
  const baseUrl = normalizeUrl(d.baseUrl, format);
  check(baseUrl, "请使用 HTTPS 地址，仅本机允许 HTTP。地址不能带账号、查询参数或片段");
  check(kind === "relay" || baseUrl === OFFICIAL[kind], "自定义地址请选择中转站");
  const name = d.name.trim();
  check(
    name.length > 0 && name.length <= 60 && !/[【】\r\n]/.test(name),
    "请填写 1 到 60 个字符的供应商名称",
  );
  check(Array.isArray(d.models) && d.models.length <= 5000, "模型列表无效或过长");
  const models = d.models.map(({ id, enabled }) => {
    check(
      typeof id === "string" &&
        familyFor(id) &&
        (kind === "relay" || familyOf(id) === OFFICIAL_FAMILY[kind]),
      "模型不受支持",
    );
    return { id, enabled: enabled === true };
  });
  check(new Set(models.map((m) => m.id)).size === models.length, "模型 ID 重复");
  return {
    name,
    kind,
    format,
    baseUrl,
    models,
    enabled: d.enabled === true && models.some((m) => m.enabled),
  };
}

export class ProviderStore {
  private state: State = { rows: [], imported: false };
  private temporary = new Map<string, string>();
  private file: string;
  private available(): boolean {
    return (
      this.vault.isEncryptionAvailable() &&
      this.vault.getSelectedStorageBackend?.() !== "basic_text"
    );
  }
  constructor(
    private dir: string,
    private vault: Vault,
    env: AIConfig,
  ) {
    this.file = join(dir, "providers.json");
    if (existsSync(this.file)) {
      const state: State = JSON.parse(readFileSync(this.file, "utf8"));
      check(Array.isArray(state.rows) && typeof state.imported === "boolean", "供应商配置读取失败");
      for (const p of state.rows) {
        check(
          /^[a-f0-9-]{36}$/.test(p.secret) &&
            existsSync(this.path(p.secret)) &&
            config(p).baseUrl === p.baseUrl,
          "供应商配置或密钥文件不完整",
        );
        // 仅补齐官方目录，保留旧引用、密钥和用户的勾选状态。中转站由用户维护。
        if (p.kind !== "relay") {
          const saved = new Map(p.models.map((m) => [m.id, m.enabled]));
          for (const model of initialProvider(p.kind).models) {
            if (saved.has(model.id)) continue;
            const previous = PREVIOUS_MODELS.get(model.id);
            if (previous) model.enabled = saved.get(previous) ?? false;
            p.models.push(model);
          }
        }
      }
      this.state = state;
    }
    if (!this.state.imported && !this.state.rows.length) this.importEnv(env);
  }
  private path(key: string): string {
    return join(this.dir, key + ".key");
  }
  private commit(state: State, keys: Map<string, Buffer>): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const temp = this.file + ".tmp-" + randomUUID();
    try {
      for (const [id, bytes] of keys)
        writeFileSync(this.path(id), bytes, { mode: 0o600, flag: "wx" });
      writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: "wx" });
      renameSync(temp, this.file);
    } catch {
      rmSync(temp, { force: true });
      for (const id of keys.keys()) rmSync(this.path(id), { force: true });
      throw new ConfigError("保存失败，请检查用户数据目录");
    }
    const old = this.state;
    this.state = state;
    for (const p of old.rows)
      if (!state.rows.some((row) => row.secret === p.secret))
        rmSync(this.path(p.secret), { force: true });
  }
  private encrypt(row: Saved, key: string): Buffer {
    check(this.available(), "系统密钥存储不可用，无法安全保存 API Key");
    return this.vault.encryptString(JSON.stringify([row.id, row.format, row.baseUrl, key]));
  }
  private importEnv(env: AIConfig): void {
    const rows: Saved[] = [];
    const keys = new Map<string, Buffer>();
    if (!env.claude.apiKey.trim() && !env.openai.apiKey.trim()) return;
    const encrypt = this.available();
    for (const kind of ["anthropic", "openai"] as const) {
      const { apiKey, baseUrl } = env[kind === "anthropic" ? "claude" : "openai"];
      if (!apiKey.trim()) continue;
      const url = normalizeUrl(baseUrl, kind);
      if (!url) {
        this.notice = "环境配置中有不支持的地址，已跳过该项。请使用 HTTPS 或本机地址";
        continue;
      }
      const data = initialProvider(kind);
      if (url !== OFFICIAL[kind]) {
        data.kind = "relay";
        data.name = (kind === "anthropic" ? "Claude" : "OpenAI") + " 中转站";
      }
      const row: Saved = {
        ...data,
        baseUrl: url,
        id: randomUUID(),
        revision: randomUUID(),
        secret: randomUUID(),
        last4: suffix(apiKey),
      };
      rows.push(row);
      if (encrypt) keys.set(row.secret, this.encrypt(row, apiKey));
      else {
        row.readOnly = true;
        this.temporary.set(row.id, apiKey);
      }
    }
    if (!rows.length) return;
    if (this.temporary.size) this.state = { rows, imported: false };
    else {
      this.commit({ rows, imported: true }, keys);
      this.notice = "已导入应用环境配置，原 .env 文件保持不变";
    }
  }
  notice = "";
  list(): ProviderView[] {
    return this.state.rows.map((p) => ({
      ...config(p),
      id: p.id,
      revision: p.revision,
      last4: p.last4.slice(-4),
      readOnly: p.readOnly === true,
    }));
  }
  private key(p: Saved): string {
    if (p.readOnly) return this.temporary.get(p.id)!;
    try {
      const [id, format, url, key] = JSON.parse(
        this.vault.decryptString(readFileSync(this.path(p.secret))),
      );
      if (id === p.id && format === p.format && url === p.baseUrl && typeof key === "string")
        return key;
    } catch {
      /* 不传播包含路径或密钥的底层错误 */
    }
    throw new ConfigError("无法读取密钥，请检查系统钥匙串或重新填写 API Key");
  }
  private prepare(d: ProviderDraft): { data: ProviderConfig; old?: Saved; key: string } {
    const data = config(d);
    const old = this.state.rows.find((p) => p.id === d.id);
    check(!d.id || (old && old.revision === d.revision), changed);
    check(!old?.readOnly, "来自 .env 的临时配置只读");
    const next = d.apiKey?.trim();
    check(
      next || (old && old.baseUrl === data.baseUrl && old.format === data.format),
      old ? "地址或格式已更改，请重新填写 API Key" : "请填写 API Key",
    );
    const key = next || this.key(old!);
    check(!/[\r\n]/.test(key), "请检查 API Key 格式");
    return { data, old, key };
  }
  target(d: ProviderDraft): { format: ProviderConfig["format"]; baseUrl: string; key: string } {
    const {
      data: { format, baseUrl },
      key,
    } = this.prepare(d);
    return { format, baseUrl, key };
  }
  save(d: ProviderDraft): void {
    const { data, old, key } = this.prepare(d);
    check(!this.temporary.size, "系统密钥存储不可用，当前环境配置只读");
    check(!this.state.rows.some((p) => p.id !== old?.id && p.name === data.name), "供应商名称重复");
    const enabledModels = new Set(data.models.filter((m) => m.enabled).map((m) => m.id));
    // 重新填写 Key 后可能对应不同账号，旧对话的交接、重试和排队目标必须失效。
    const same =
      old &&
      !d.apiKey?.trim() &&
      old.format === data.format &&
      old.baseUrl === data.baseUrl &&
      old.enabled === data.enabled &&
      old.models.every((m) => !m.enabled || enabledModels.has(m.id));
    const row: Saved = {
      ...data,
      id: old?.id ?? randomUUID(),
      revision: same ? old.revision : randomUUID(),
      secret: randomUUID(),
      last4: suffix(key),
    };
    this.commit(
      {
        imported: true,
        rows: old ? this.state.rows.map((p) => (p === old ? row : p)) : [...this.state.rows, row],
      },
      new Map([[row.secret, this.encrypt(row, key)]]),
    );
  }
  remove(id: string): void {
    const p = this.state.rows.find((p) => p.id === id);
    check(p && !p.readOnly, changed);
    this.commit({ imported: true, rows: this.state.rows.filter((r) => r !== p) }, new Map());
  }
  describe(ref: string): ModelOption | undefined {
    return providerOptions(this.state.rows).find((m) => m.id === ref);
  }
  resolve(ref: string): { option: ModelOption; apiKey: string; provider: ProviderConfig } {
    const option = this.describe(ref);
    check(option, changed);
    const provider = this.state.rows.find((p) => p.id === option.providerId)!;
    return { option, apiKey: this.key(provider), provider };
  }
}
function suffix(key: string): string {
  return key.length > 4 ? key.slice(-4) : "";
}
