import type { EncodingId } from "./types/encoding";

const read = [
  "workspace_listDir",
  "workspace_readFile",
  "workspace_search",
  "codebase_semantic",
  "editor_getActiveFile",
  "git_status",
  "git_diff",
];
export const MODE_TOOLS = {
  chat: read,
  plan: read,
  agent: [...read, "isolated_test", "workspace_writeFile", "terminal_execute"],
  debug: [...read, "isolated_test", "terminal_execute"],
};
export const CONFIRMED_TOOLS = ["isolated_test", "workspace_writeFile", "terminal_execute"];
export const REVIEW_LIMIT = 5;
export const FILE_LIMIT = 3;
export const REVIEW_TIMEOUT = 15000;
export type ApprovalMode = "manual" | "review";
export interface TestScope {
  path: string;
  files: string[];
  bytes: number;
  digest: string;
  review: boolean;
  /** 只记录按拟议规则的判断，不能作为执行许可。 */
  rehearsal?: boolean;
  autoRun?: boolean;
}
export interface TestResult {
  launched?: boolean;
  outcome:
    | "passed"
    | "failed"
    | "empty"
    | "skipped"
    | "invalid"
    | "cancelled"
    | "timeout"
    | "limit"
    | "unavailable"
    | "unknown";
  total: number;
  passed: number;
  failed: number;
  code: number | null;
  elapsedMs: number;
  cleaned: boolean;
  stale: boolean;
}
export interface TaskPermission {
  test?: TestScope;
  policy: ApprovalMode;
  files: string[];
}
export interface ApprovalTask extends TaskPermission {
  conversation: string;
  message: string;
  root: string;
  mode: "agent" | "debug";
  target: string;
  intent: string;
}
export type ApprovalRequest =
  | { kind: "trial"; action: "status" | "enable" | "disable" | "recover" }
  | { kind: "previewTest"; root: string; path: string }
  | { kind: "start"; task: ApprovalTask }
  | { kind: "prepare"; run: string; call: string; name: string; args: Record<string, unknown> }
  | {
      kind: "execute";
      run: string;
      ticket: string;
      original?: string | null;
      encoding?: EncodingId;
      content?: string;
    }
  | { kind: "reject"; run: string; ticket: string }
  | { kind: "cancel"; run: string };
export interface CommandPreview {
  program: string;
  args: string[];
  cwd: string;
}
export interface CommandSummary {
  reason: "exit" | "cancel" | "scope" | "timeout" | "limit" | "startup";
  state: "finished" | "stopped" | "unknown" | "notStarted";
  code: number | null;
  signal: string | null;
  elapsedMs: number;
  bytes: number;
  changed: string[];
  partial: boolean;
}
export interface ApprovalLog {
  test?: TestScope;
  testResult?: TestResult;
  automatic?: boolean;
  expired?: boolean;
  rehearsalResult?: "eligible" | "denied" | "manual";
  advice?: "approved" | "denied" | "manual";
  preview?: CommandPreview;
  execution?: CommandSummary;
  stopping?: boolean;
  testStage?: "running" | "cleaning";
  manualMode?: boolean;
  decision: "reviewing" | "approved" | "manual" | "denied" | "cancelled";
  reason: string;
  reviews: number;
  time: number;
}
export interface TrialStatus {
  available: boolean;
  enabled: boolean;
  recovery: boolean;
  message?: string;
}
export interface ApprovalResponse {
  reviews?: number;
  trial?: TrialStatus;
  expiresAt?: number;
  expired?: boolean;
  test?: TestScope;
  testResult?: TestResult;
  success: boolean;
  run?: string;
  ticket?: string;
  log?: ApprovalLog;
  execution?: CommandSummary;
  error?: string;
  data?: unknown;
  snapshot?: { path: string; original: string; encoding: EncodingId };
}
export function protectedFile(file: string): boolean {
  return /(^|[\\/])(?:\.ssh|\.aws|\.gnupg|\.kube|\.env[^\\/]*|\.npmrc|\.netrc|\.git-credentials|id_(?:rsa|ed25519)|[^\\/]*\.(?:pem|p12|pfx|key))([\\/]|$)/i.test(
    file,
  );
}
// Automatically reviewed files must be ordinary source files, never configuration or build entrypoints.
export function reviewableSource(path: string): boolean {
  const parts = path.replace(/\\/g, "/").toLowerCase().split("/");
  return (
    !protectedFile(path) &&
    !path.includes(":") &&
    !/[\u202a-\u202e\u2066-\u2069]/.test(path) &&
    !parts.some(
      (p) =>
        !p ||
        p.startsWith(".") ||
        /^(?:node_modules|dist|vendor|out|build|workflows?|scripts?|hooks?|bin|ci|deploy|tools|infra|config|generated|coverage)$/.test(
          p,
        ),
    ) &&
    !/(?:config|secrets?|token|password|credentials?|private|auth|build|deploy|release|publish|install|setup|permission|security|policy|workflow|lockfile|webpack|rollup|vite\.|gulp|grunt|babel|\.min\.|generated)/i.test(
      path,
    ) &&
    /\.(?:[jt]sx?|vue|svelte|css|scss|py|rs|go|java|kt|swift|rb|cpp|c|h)$/i.test(path)
  );
}

/** 换行符换成和原来的文件一样的 */
export function withLineEndingsOf(original: string, content: string): string {
  const all = original.match(/\n/g)?.length ?? 0;
  if (all === 0) return content;
  const windows = original.match(/\r\n/g)?.length ?? 0;
  return content.replace(/\r?\n/g, windows > all - windows ? "\r\n" : "\n");
}

export const sensitive =
  /(?:\b(?:password|passwd|secret|token|api[_-]?key|authorization|credential|private[_-]?key)\b|bearer\s+\S+|-----BEGIN |(?:sk-|gh[pousr]_|AKIA)[\w-]{8,}|:\/\/[^/\s]+:[^/\s]+@|[a-z0-9_+/=-]{40,}|[\u202a-\u202e\u2066-\u2069])/i;

/** 只判断输入格式。存在性、版本和环境仍由主进程核对。 */
export function validTestPath(target: string): boolean {
  return !(
    typeof target !== "string" ||
    target.length > 240 ||
    !/^([\p{L}\p{N}_-]+\/)*[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.test\.(?:js|cjs|mjs|ts)$/u.test(
      target,
    ) ||
    /(?:^|\/)(node_modules|vendor|dist|build|out|coverage)(?:\/|$)/i.test(target) ||
    protectedFile(target) ||
    sensitive.test(target)
  );
}
