import type { CommandPlan } from "./managedCommand";
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { isToolCallBlocked } from "../../core/ai/tools/schemas";
import { readFileWithEncoding, writeFileWithEncoding } from "../../core/encoding";
import { isWithinWorkspace } from "./guards";
import { previewTest, runTest, TestIssue, snapshot } from "./isolatedTest";
import {
  sensitive,
  type TestReviewInput,
  reviewInput,
  type ReviewResult,
  type ReviewInput,
} from "./fileReview";
import {
  protectedFile,
  withLineEndingsOf,
  FILE_LIMIT,
  REVIEW_LIMIT,
  REVIEW_TIMEOUT,
  MODE_TOOLS,
  CONFIRMED_TOOLS,
  type TestScope,
  type ApprovalRequest,
  type ApprovalResponse,
  type ApprovalTask,
  type ApprovalLog,
} from "../../shared/agentPermissions";

interface Dependencies {
  progress?(run: string, stage: "running" | "cleaning" | "revoked"): void;
  confirmSelection?(task: ApprovalTask, test: TestScope): Promise<boolean>;
  trialEnabled?(): boolean;
  root(): string | null;
  available(target: string): boolean;
  review(
    target: string,
    input: ReviewInput | TestReviewInput,
    signal: AbortSignal,
  ): Promise<ReviewResult>;
  plan(command: string, cwd: string, root: string): CommandPlan;
  command(plan: CommandPlan, signal: AbortSignal): Promise<ApprovalResponse>;
  changed(file: string): void;
}
type Snapshot = ReturnType<typeof readFileWithEncoding>;
type Action =
  | { kind: "test"; scope: TestScope }
  | { kind: "write"; file: string; content: string; before: Snapshot | null }
  | { kind: "command"; command: string; cwd: string; plan: CommandPlan };
interface Ticket {
  id: string;
  expires: number;
  action: Action;
  key: string;
  auto: boolean;
}
interface Session {
  id: string;
  consentUntil?: number;
  launched?: boolean;
  task: ApprovalTask;
  calls: Set<string>;
  denied: Set<string>;
  bases: Map<string, string>;
  reviews: number;
  pending?: Ticket;
  busy?: boolean;
  tested?: boolean;
  controller?: AbortController;
}
const failure = (error: string): ApprovalResponse => ({ success: false, error });
const stale = "本次授权已失效，请重新确认";
const validity = 300000;
const forbidsTesting =
  /(?:先别|不要|禁止|不许|请勿|不得|无需|不必|不)\s*(?:跑|执行|运行|测试)|(?:只|仅)(?:做计划|讨论|分析|解释|查看)|等我确认|(?:do not|don't|never)\s+(?:run|execute|test)\b/i;
function checkedPath(root: string, raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0")) throw Error(stale);
  const file = path.resolve(root, raw);
  if (!isWithinWorkspace(file, root) || protectedFile(file)) throw Error(stale);
  // Keep the name shown in the UI identical to the file actually touched.
  const relative = path.relative(root, file);
  if (relative.startsWith(".." + path.sep) || path.isAbsolute(relative) || relative === "..")
    throw Error(stale);
  let cursor = root;
  for (const part of relative.split(path.sep)) {
    cursor = path.join(cursor, part);
    if (fs.lstatSync(cursor, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error(stale);
  }
  return file;
}
function read(file: string): Snapshot | null {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1) throw Error(stale);
  const data = readFileWithEncoding(file);
  if (!data.lossless || data.content.includes("\uFFFD")) throw Error(stale);
  return data;
}
function same(a: Snapshot | null, b: Snapshot | null): boolean {
  return a?.encoding === b?.encoding && a?.content === b?.content;
}
export class AgentApprovals {
  private current?: Session;
  constructor(private deps: Dependencies) {}
  private running?: Promise<ApprovalResponse>;
  cancel(reason = "cancel"): Promise<ApprovalResponse> | undefined {
    const old = this.current;
    this.current = undefined;
    old?.controller?.abort(reason);
    if (reason === "scope" && old?.consentUntil) this.deps.progress?.(old.id, "revoked");
    return this.running;
  }
  checkTarget(): void {
    if (this.current && !this.valid(this.current)) this.cancel("scope");
  }
  suspend(): void {
    if (this.current?.task.test?.rehearsal || this.current?.task.test?.autoRun)
      this.cancel("scope");
  }
  disableTrial(): void {
    if (this.current?.task.test?.autoRun) this.cancel("scope");
  }
  private valid(s: Session): boolean {
    return (
      this.current === s &&
      this.deps.root() === s.task.root &&
      this.deps.available(s.task.target) &&
      (!s.task.test?.autoRun || this.deps.trialEnabled?.() === true) &&
      (s.consentUntil === undefined || s.launched === true || Date.now() < s.consentUntil)
    );
  }
  private async start(task: ApprovalTask): Promise<ApprovalResponse> {
    if (
      !task.conversation ||
      !task.message ||
      !task.root ||
      task.root !== this.deps.root() ||
      !["agent", "debug"].includes(task.mode) ||
      !["manual", "review"].includes(task.policy) ||
      !this.deps.available(task.target) ||
      typeof task.intent !== "string" ||
      !Array.isArray(task.files) ||
      task.files.length > FILE_LIMIT ||
      (task.policy === "review" && task.mode !== "agent")
    )
      return failure(stale);
    if (this.running) return failure("本机命令仍在运行或清理，请稍后再试");
    this.cancel();
    const id = randomUUID();
    const s: Session = {
      id,
      task,
      calls: new Set(),
      denied: new Set(),
      bases: new Map(),
      reviews: 0,
    };
    this.current = s;
    const test = task.test;
    if (test?.rehearsal || test?.autoRun) {
      // 原生确认前不能发对话请求。演练和试用的许可互斥，不能从建议推断自动执行。
      try {
        if (
          (test.autoRun &&
            (test.autoRun !== true || test.rehearsal || !this.deps.trialEnabled?.())) ||
          task.mode !== "agent" ||
          task.policy !== "review" ||
          test.review !== true ||
          task.files.length ||
          !task.intent.trim() ||
          task.intent.length > 1600 ||
          sensitive.test(task.intent) ||
          task.intent.includes("\0") ||
          forbidsTesting.test(task.intent) ||
          (test.autoRun &&
            /先.{0,8}(?:改|修复|编辑|写入).{0,15}(?:再|后).{0,6}(?:测|跑|执行|验证)/.test(
              task.intent,
            ))
        )
          return failure("请核对任务和试用开关。仅支持单项测试，不能同时授权修改文件。");
        const scope = await previewTest(task.root, test.path);
        if (
          !this.valid(s) ||
          scope.digest !== test.digest ||
          scope.files.length !== 1 ||
          scope.path.endsWith(".ts")
        )
          return failure("仅支持版本未变化的独立 Node 测试");
        if (!(await this.deps.confirmSelection?.(task, scope)))
          return failure(
            (test.autoRun ? "已取消自动运行" : "已取消演练") +
              "，未发送消息。草稿已保留，请重新选择测试。",
          );
        if (!this.valid(s) || snapshot(task.root, scope.path).scope.digest !== scope.digest)
          return failure(stale);
        s.consentUntil = Date.now() + validity;
      } finally {
        if (!s.consentUntil && this.current === s) this.cancel();
      }
    }
    return { success: true, run: id, expiresAt: s.consentUntil };
  }
  private async inspect(s: Session, action: Action): Promise<ReviewResult> {
    const manual = (reason: string): ReviewResult => ({ decision: "manual", reason });
    if (action.kind === "command") return manual("终端命令始终由你确认，可能改动项目或联网");
    if (action.kind === "test") {
      if (s.task.policy !== "review" || !action.scope.review) return manual("已核对副本范围");
      if (s.reviews >= REVIEW_LIMIT) return manual("已达到本次审核上限，未发起请求");
      if (
        !s.task.intent.trim() ||
        s.task.intent.length > 1600 ||
        sensitive.test(s.task.intent) ||
        s.task.intent.includes("\0")
      )
        return manual("任务内容不适合发送审核，仅供人工判断");
      const result = await this.review(s, {
        kind: "isolated_test",
        intent: s.task.intent,
        target: action.scope.path,
        files: action.scope.files,
        environment:
          "Linux ARM64 · 只读副本 · 无网络 · 不回写 · 2 vCPU / 2 GiB · 60 秒 · 输出 1 MiB",
        returns: "仅状态、用例数、退出码、清理结果、版本状态与耗时",
      });
      if (result.decision === "approved")
        return { decision: "approved", reason: "测试与本次要求一致" };
      return result;
    }
    if (s.task.policy !== "review") return manual("逐次确认文件写入");
    const { file, before, content } = action;
    if (!before) return manual("新建文件无法自动还原");
    if (!s.task.files.some((p) => typeof p === "string" && path.resolve(s.task.root, p) === file))
      return manual("文件不在本次勾选范围内");
    if (!s.bases.has(file) && s.bases.size >= FILE_LIMIT) return manual("已达到本次任务的文件上限");
    if (s.reviews >= REVIEW_LIMIT) return manual("本次任务审核次数已用完");
    const relative = path.relative(s.task.root, file).replace(/\\/g, "/");
    const input = reviewInput(
      s.task.intent,
      relative,
      s.bases.get(file) ?? before.content,
      before.content,
      content,
    );
    if (typeof input === "string") return manual(input);
    return this.review(s, input);
  }
  private async review(s: Session, input: ReviewInput | TestReviewInput): Promise<ReviewResult> {
    const manual = (reason: string): ReviewResult => ({ decision: "manual", reason });
    const ctl = new AbortController();
    s.controller = ctl;
    s.reviews++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const interrupted = new Promise<ReviewResult>((resolve) => {
        ctl.signal.addEventListener("abort", () => resolve(manual("审核超时，未执行")), {
          once: true,
        });
        timer = setTimeout(() => ctl.abort(), REVIEW_TIMEOUT);
      });
      return await Promise.race([interrupted, this.deps.review(s.task.target, input, ctl.signal)]);
    } catch {
      return manual("审核服务不可用，未执行");
    } finally {
      clearTimeout(timer);
      s.controller = undefined;
    }
  }
  private async prepare(
    s: Session,
    r: Extract<ApprovalRequest, { kind: "prepare" }>,
  ): Promise<ApprovalResponse> {
    if (
      s.controller ||
      s.pending ||
      !r.call ||
      (s.consentUntil !== undefined && r.name !== "isolated_test") ||
      s.calls.has(r.call) ||
      !CONFIRMED_TOOLS.includes(r.name) ||
      !MODE_TOOLS[s.task.mode].includes(r.name) ||
      isToolCallBlocked(r.name, r.args).blocked
    )
      return failure("操作重复或当前模式不允许");
    s.calls.add(r.call);
    const root = s.task.root;
    let action: Action;
    if (r.name === "isolated_test") {
      const selection = s.task.test;
      if (!selection || s.tested || !r.args || Object.keys(r.args).length !== 0)
        return failure("只允许本次选定的测试，不能追加参数或重复运行");
      s.tested = true;
      if (forbidsTesting.test(s.task.intent)) return failure("任务限制与运行测试冲突，未执行");
      const scope = await previewTest(root, selection.path);
      if (!this.valid(s) || scope.digest !== selection.digest)
        return failure("输入或账号已变更，请重新选择");
      action = {
        kind: "test",
        scope: {
          ...scope,
          review: selection.review === true && s.task.policy === "review",
          rehearsal: !!selection.rehearsal,
          autoRun: selection.autoRun === true && s.consentUntil !== undefined,
        },
      };
    } else if (r.name === "workspace_writeFile") {
      const file = checkedPath(root, r.args.path);
      if (
        typeof r.args.content !== "string" ||
        isToolCallBlocked(r.name, { path: file.replace(/\\/g, "/") }).blocked
      )
        return failure("该路径或内容不允许写入");
      action = { kind: "write", file, content: r.args.content, before: read(file) };
    } else {
      if (s.task.test) return failure("本次已指定隔离测试，不允许改为本机命令");
      const cwd = checkedPath(root, r.args.cwd || root);
      if (
        typeof r.args.command !== "string" ||
        !r.args.command.trim() ||
        !fs.statSync(cwd).isDirectory()
      )
        return failure("无效的命令或工作目录");
      action = {
        kind: "command",
        command: r.args.command,
        cwd,
        plan: this.deps.plan(r.args.command, cwd, root),
      };
    }
    const key =
      action.kind === "test"
        ? "test:" + action.scope.digest
        : action.kind === "write"
          ? action.file
          : JSON.stringify([action.cwd, action.command.trim()]);
    if (s.denied.has(key)) return failure("本次任务已拒绝该目标，请勿重复申请");
    const result = await this.inspect(s, action);
    if (!this.valid(s)) return failure(stale);
    const automatic =
      action.kind === "test" && action.scope.autoRun === true && result.decision === "approved";
    const log: ApprovalLog = {
      ...result,
      ...(action.kind === "test"
        ? {
            test: action.scope,
            advice: result.decision,
            rehearsalResult: action.scope.rehearsal
              ? result.decision === "approved"
                ? "eligible"
                : result.decision
              : undefined,
            automatic,
            decision: automatic
              ? ("approved" as const)
              : result.decision === "denied"
                ? ("denied" as const)
                : ("manual" as const),
          }
        : {}),
      preview: action.kind === "command" ? action.plan.preview : undefined,
      manualMode: s.task.policy === "manual",
      reviews: s.reviews,
      time: Date.now(),
    };
    if (result.decision === "denied") {
      s.denied.add(key);
      return { success: false, log, error: "自动审核拒绝 · " + log.reason };
    }
    if (
      action.kind === "test" &&
      snapshot(root, action.scope.path).scope.digest !== action.scope.digest
    )
      return failure("审核期间输入已变化，请重新选择");
    const auto = automatic || (action.kind === "write" && result.decision === "approved");
    const id = randomUUID();
    s.pending = { id, action, key, expires: s.consentUntil ?? Date.now() + validity, auto };
    return {
      success: true,
      ticket: id,
      expiresAt: s.pending.expires,
      log,
      snapshot:
        auto && action.kind === "write" && action.before
          ? { path: action.file, original: action.before.content, encoding: action.before.encoding }
          : undefined,
    };
  }
  async handle(r: ApprovalRequest): Promise<ApprovalResponse> {
    try {
      if (r.kind === "trial") return failure("请通过设置管理本机试用");
      if (r.kind === "previewTest") {
        if (!r.root || r.root !== this.deps.root()) return failure(stale);
        const test = await previewTest(r.root, r.path);
        return this.deps.root() === r.root ? { success: true, test } : failure(stale);
      }
      if (r.kind === "start") return await this.start(r.task);
      const s = this.current;
      if (!s || r.run !== s.id) return failure(stale);
      if (r.kind === "cancel") {
        this.cancel();
        return { success: true };
      }
      if (!this.valid(s)) {
        this.cancel();
        return { ...failure(stale), expired: true };
      }
      if (r.kind === "prepare") {
        if (s.busy) return failure("正在核对本次操作");
        s.busy = true;
        try {
          const response = await this.prepare(s, r);
          return this.valid(s)
            ? { ...response, reviews: s.reviews }
            : { ...failure(stale), expired: true, reviews: s.reviews };
        } finally {
          s.busy = false;
        }
      }
      const t = s.pending;
      if (!t || t.id !== r.ticket) return failure(stale);
      // Consume before any I/O, even when the check fails.
      s.pending = undefined;
      if (r.kind === "reject") {
        s.denied.add(t.key);
        return { success: true };
      }
      if (r.kind !== "execute" || t.expires <= Date.now())
        return { ...failure(stale), expired: true };
      const a = t.action;
      if (a.kind === "command" || a.kind === "test") {
        if (a.kind === "command") {
          checkedPath(s.task.root, a.cwd);
          if (!fs.statSync(a.cwd).isDirectory()) return failure("工作目录已失效");
        }
        const controller = new AbortController();
        s.controller = controller;
        try {
          this.running =
            a.kind === "test"
              ? runTest(
                  s.task.root,
                  a.scope,
                  controller.signal,
                  (stage) => {
                    if (stage === "running") s.launched = true;
                    this.deps.progress?.(s.id, stage);
                  },
                  t.auto ? () => this.valid(s) && t.expires > Date.now() : undefined,
                )
              : this.deps.command(a.plan, controller.signal);
          const response = await this.running;
          if (response.execution && response.execution.state !== "finished" && this.current === s)
            this.cancel();
          return response;
        } finally {
          this.running = undefined;
          s.controller = undefined;
        }
      }
      const file = checkedPath(s.task.root, a.file);
      const now = read(file);
      if (
        !same(now, a.before) ||
        r.original !== (now?.content ?? null) ||
        r.encoding !== now?.encoding ||
        r.content !== a.content
      )
        return failure("文件或内容已变化，未写入。请重新预览");
      if (!now) fs.mkdirSync(path.dirname(file), { recursive: true });
      const text = withLineEndingsOf(now?.content ?? "", a.content);
      writeFileWithEncoding(file, text, now?.encoding);
      if (t.auto && now && !s.bases.has(file)) s.bases.set(file, now.content);
      this.deps.changed(file);
      return { success: true };
    } catch (e) {
      if (e instanceof TestIssue) return failure(e.message);
      if (r.kind === "previewTest") return failure("未找到测试或所需文件，请核对已保存的相对路径");
      return failure("无法确认目录、文件状态或操作权限，操作已暂停");
    }
  }
}
