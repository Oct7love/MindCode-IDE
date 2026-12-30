import type {
  ApprovalTask,
  ApprovalLog,
  ApprovalRequest,
  ApprovalResponse,
} from "../../shared/agentPermissions";
import { useFileStore } from "../stores/useFileStore";
import type { ToolCallStatus } from "../stores/useAIStore";
import { agentToolService, type WriteApproval, type ToolResult } from "./agentToolService";

async function request(arg: ApprovalRequest): Promise<ApprovalResponse> {
  try {
    return await window.mindcode.agentApproval(arg);
  } catch {
    return {
      success: false,
      error:
        arg.kind === "execute"
          ? "执行中断，结果未知，请先检查工作区"
          : "无法核对权限，操作未获批准",
    };
  }
}

export function dirtyInputs(root: string, files: string[]): boolean {
  const base = root.replace(/\\/g, "/").replace(/\/$/, "") + "/";
  return useFileStore
    .getState()
    .openFiles.some(
      (f) => f.isDirty && files.some((name) => base + name === f.path.replace(/\\/g, "/")),
    );
}
export class ApprovalSession {
  private run?: string;
  private cancelled = false;
  constructor(private task: ApprovalTask) {}
  get messageId(): string {
    return this.task.message;
  }
  onInvalid?: (reason: string, path: string) => void;
  private timer?: ReturnType<typeof setTimeout>;
  private unwatch?: () => void;
  private due?: number;
  private checkTime = (): void => {
    if (!this.cancelled && this.due !== undefined && Date.now() >= this.due)
      this.invalidate("本次授权已失效，测试未启动");
  };
  private invalidate(reason: string): void {
    if (this.cancelled) return;
    this.cancel();
    this.onInvalid?.(reason, this.task.test?.path ?? "");
  }
  private watch(until: number): void {
    this.clearWatch();
    this.due = until;
    this.timer = setTimeout(this.checkTime, Math.max(0, until - Date.now()));
    window.addEventListener("focus", this.checkTime);
    document.addEventListener("visibilitychange", this.checkTime);
    const off = window.mindcode.onTestProgress?.((event) => {
      if (event.run !== this.run) return;
      if (event.stage === "revoked") this.invalidate("本次授权已收回");
      if (event.stage === "running") this.stopClock();
    });
    const files = useFileStore.subscribe(() => {
      const scope = this.task.test;
      if (this.due && scope && dirtyInputs(this.task.root, scope.files))
        this.invalidate("输入有未保存的修改，测试未启动");
    });
    this.unwatch = () => {
      off?.();
      files();
    };
  }
  private stopClock(): void {
    if (this.due === undefined) return;
    clearTimeout(this.timer);
    this.due = undefined;
    window.removeEventListener("focus", this.checkTime);
    document.removeEventListener("visibilitychange", this.checkTime);
  }
  private clearWatch(): void {
    this.stopClock();
    this.unwatch?.();
    this.unwatch = undefined;
  }
  /** 在首个对话请求前登记单次选择，取消时保留输入。 */
  async beginSelection(): Promise<string | undefined> {
    const scope = this.task.test;
    if (
      (!scope?.rehearsal && !scope?.autoRun) ||
      this.run ||
      this.cancelled ||
      dirtyInputs(this.task.root, scope.files)
    )
      return "请保存输入并重新选择测试范围";
    const opened = await request({ kind: "start", task: this.task });
    if (!opened.run) return opened.error || "未确认本次范围";
    this.run = opened.run;
    if (this.cancelled || dirtyInputs(this.task.root, scope.files)) {
      this.cancel();
      return "输入已变更，请重新选择";
    }
    if (!opened.expiresAt) {
      this.cancel();
      return "确认已失效，请重新选择";
    }
    this.watch(opened.expiresAt);
  }
  cancel(): void {
    this.clearWatch();
    this.cancelled = true;
    if (this.run) void request({ kind: "cancel", run: this.run });
  }
  async perform(
    call: ToolCallStatus,
    confirm: () => Promise<boolean | WriteApproval>,
    report: (entry: ApprovalLog) => void,
    start: () => void,
  ): Promise<ToolResult> {
    const stopped = { success: false, error: "已停止" };
    if (!this.run) {
      if (this.task.test?.rehearsal || this.task.test?.autoRun)
        return { success: false, error: "需要重新确认测试范围" };
      const opened = await request({ kind: "start", task: this.task });
      if (!opened.run) return opened;
      this.run = opened.run;
      if (this.cancelled) {
        this.cancel();
        return stopped;
      }
    }
    const run = this.run;
    if (this.cancelled) return stopped;
    if (this.task.policy === "review" && call.name === "workspace_writeFile") {
      const error = await agentToolService.checkReview(call.args);
      if (this.cancelled) return stopped;
      if (error) return { success: false, error };
      report({
        decision: "reviewing",
        reason: "正在核对任务与文件范围",
        time: Date.now(),
        reviews: 0,
      });
    }
    const scope = call.name === "isolated_test" ? this.task.test : undefined;
    const dirty = (): boolean => !!scope && dirtyInputs(this.task.root, scope.files);
    const unsaved = { success: false, error: "测试输入有未保存的修改，请保存后重新选择" };
    if (scope) {
      if (dirty()) return unsaved;
      report({
        test: scope,
        decision: "reviewing",
        reason: scope.review
          ? scope.autoRun
            ? "正在核对范围并请求独立审核"
            : "核对副本并请求独立审核，不会自动启动"
          : "正在核对离线环境和输入版本",
        time: Date.now(),
        reviews: 0,
      });
    }
    const result = await request({
      kind: "prepare",
      run,
      call: call.id,
      name: call.name,
      args: call.args,
    });
    if (this.cancelled) return stopped;
    if (scope && result.expired) {
      this.invalidate("本次授权已失效，测试未启动");
      return stopped;
    }
    if (scope && result.ticket && result.expiresAt && this.onInvalid) this.watch(result.expiresAt);
    if (scope && dirty() && result.ticket) {
      await request({ kind: "reject", run, ticket: result.ticket });
      report({
        test: scope,
        decision: "cancelled",
        reason: unsaved.error,
        time: Date.now(),
        reviews: result.log?.reviews ?? 0,
      });
      return unsaved;
    }
    if (result.log) report(result.log);
    else if (scope)
      report({
        test: scope,
        decision: "cancelled",
        reason: result.error || "未取得有效许可",
        time: Date.now(),
        reviews: result.reviews ?? 0,
      });
    else if (this.task.policy === "review" && call.name === "workspace_writeFile")
      report({ decision: "cancelled", reason: "未取得有效批准", time: Date.now(), reviews: 0 });
    const ticket = result.ticket;
    if (!result.success || !ticket || !result.log)
      return { success: false, error: result.error || "授权无效" };
    const automatic =
      scope?.autoRun === true &&
      result.log.automatic === true &&
      result.log.decision === "approved" &&
      result.log.advice === "approved" &&
      result.log.test?.digest === scope.digest;
    let approval: WriteApproval | undefined;
    if (
      result.log.decision === "approved" &&
      result.snapshot &&
      call.name === "workspace_writeFile" &&
      typeof call.args.content === "string"
    ) {
      approval = { ...result.snapshot, workspace: this.task.root, content: call.args.content };
    } else if (result.log.decision === "manual") {
      const allowed = await confirm();
      if (this.cancelled) return stopped;
      if (!allowed || dirty()) {
        await request({ kind: "reject", run, ticket });
        if (scope)
          report({
            ...result.log,
            decision: "cancelled",
            reason: allowed ? unsaved.error : "已取消，未启动",
          });
        return allowed ? unsaved : { success: false, error: "用户取消" };
      }
      if (typeof allowed === "object") approval = allowed;
    } else if (!automatic) return { success: false, error: "未获得有效批准" };
    this.checkTime();
    if (this.cancelled) return stopped;
    if (
      call.name === "isolated_test" &&
      (!scope || !result.log.test || (result.log.decision !== "manual" && !automatic))
    )
      return { success: false, error: "缺少本次人工确认" };
    start();
    if (scope) {
      const log = result.log;
      const unsubscribe = window.mindcode.onTestProgress?.((event) => {
        if (event.run === run && event.stage !== "revoked")
          report({ ...log, testStage: event.stage, stopping: this.cancelled });
      });
      const response = await request({ kind: "execute", run, ticket }).finally(() =>
        unsubscribe?.(),
      );
      this.clearWatch();
      if (response.expired || response.error === "本次授权已失效") {
        this.invalidate("本次授权已失效，测试未启动");
        return stopped;
      }
      const summary = response.testResult;
      if (summary && dirty()) summary.stale = true;
      report({
        ...result.log,
        testResult: summary,
        decision: summary ? result.log.decision : "cancelled",
        reason: summary ? result.log.reason : response.error || "结果未知",
      });
      const success = response.success && !!summary && !summary.stale;
      return {
        success,
        data: summary,
        error: success
          ? undefined
          : summary?.stale
            ? "结果对应旧版本"
            : response.error || "隔离执行结果未知",
      };
    }
    if (call.name === "terminal_execute") {
      const response = await request({ kind: "execute", run, ticket });
      report({
        ...result.log,
        execution: response.execution,
        reason: response.execution ? "本机执行 · 仅本次人工授权" : response.error || "执行结果未知",
      });
      return agentToolService.truncateResult(response);
    }
    if (!approval) return { success: false, error: "缺少已核对的文件版本" };
    const write = await agentToolService.execute(call.name, call.args, approval, () =>
      this.cancelled
        ? Promise.resolve(stopped)
        : request({
            kind: "execute",
            run,
            ticket,
            original: approval.original,
            encoding: approval.encoding,
            content: approval.content,
          }),
    );
    if (!write.success) await request({ kind: "reject", run, ticket });
    return write;
  }
}
