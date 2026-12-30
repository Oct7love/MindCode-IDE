import {
  type Mock,
  type MockInstance,
  it,
  describe,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";
import { mkdtempSync, writeFileSync, linkSync, symlinkSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { ReviewResult } from "../../../main/security/fileReview";
import { AgentApprovals } from "../../../main/security/agentApprovals";
import * as runner from "../../../main/security/isolatedTest";
import type { ApprovalResponse, ApprovalTask, TestScope } from "../../../shared/agentPermissions";

let root: string;
const file = "a.test.mjs";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mc-isolated-"));
  writeFileSync(join(root, file), "// fixture");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

describe("隔离输入与摘要", () => {
  it.each([
    "../a.test.ts",
    "/a.test.ts",
    "x/.env.test.js",
    "node_modules/a.test.js",
    "a.js",
    "a.test.mjs\n",
    "test; echo.test.mjs",
  ])("拒绝 %s", (name) => expect(() => runner.snapshot(root, name)).toThrow());
  it.skipIf(process.platform === "win32")("版本固定，链接不进入副本", () => {
    const before = runner.snapshot(root, file).scope;
    writeFileSync(join(root, file), "// changed");
    expect(runner.snapshot(root, file).scope.digest).not.toBe(before.digest);
    symlinkSync(join(root, file), join(root, "b.test.mjs"));
    expect(() => runner.snapshot(root, "b.test.mjs")).toThrow();
    linkSync(join(root, file), join(root, "c.test.mjs"));
    expect(() => runner.snapshot(root, file)).toThrow();
  });
  const tap = "TAP version 13\nok 1 - actual\n1..1\n# tests 1\n# pass 1\n# fail 0\n";
  it("Node 空文件、跳过、冲突字段和异常退出不能通过", () => {
    expect(runner.parseReport(file, tap, 0).outcome).toBe("passed");
    expect(runner.parseReport(file, tap.replace("actual", file), 0).outcome).toBe("empty");
    expect(runner.parseReport(file, tap.replace("pass 1", "pass 0"), 0).outcome).toBe("skipped");
    expect(runner.parseReport(file, tap + "# pass 1\n", 0).outcome).toBe("invalid");
    expect(runner.parseReport(file, tap, 1).outcome).toBe("failed");
  });
  it("Vitest 只回传计数和固定状态", () => {
    const report = JSON.stringify({
      success: true,
      numTotalTests: 1,
      numPassedTests: 1,
      numFailedTests: 0,
      testResults: [{ assertionResults: [{ title: "sensitive" }] }],
    });
    expect(runner.parseReport("a.test.ts", report, 0)).toEqual({
      total: 1,
      passed: 1,
      failed: 0,
      code: 0,
      outcome: "passed",
    });
    expect(runner.parseReport("a.test.ts", report + "again", 0).outcome).toBe("invalid");
  });
});

describe.skipIf(process.platform === "win32")("单项测试审核", () => {
  const setup = async (
    overrides: Partial<ApprovalTask> = {},
  ): Promise<{
    review: Mock<() => Promise<{ decision: "approved"; reason: string }>>;
    launch: MockInstance<typeof runner.runTest>;
    prepare: (args?: Record<string, unknown>, name?: string) => Promise<ApprovalResponse>;
    execute: (ticket: string) => Promise<ApprovalResponse>;
  }> => {
    const scope: TestScope = { ...runner.snapshot(root, file).scope, review: true };
    const review = vi.fn(async () => ({ decision: "approved" as const, reason: "within" }));
    const launch = vi.spyOn(runner, "runTest").mockResolvedValue({ success: true });
    vi.spyOn(runner, "previewTest").mockResolvedValue(scope);
    const gate = new AgentApprovals({
      root: () => root,
      available: () => true,
      review,
      command: vi.fn(),
      changed: vi.fn(),
      plan: vi.fn(),
    });
    const { run } = await gate.handle({
      kind: "start",
      task: {
        conversation: "c",
        message: "m",
        root,
        mode: "agent",
        policy: "review",
        target: "mock",
        intent: "运行数学测试",
        files: [],
        test: scope,
        ...overrides,
      },
    });
    let n = 0;
    const prepare = (
      args: Record<string, unknown> = {},
      name = "isolated_test",
    ): Promise<ApprovalResponse> =>
      gate.handle({ kind: "prepare", run: run!, call: String(++n), name, args });
    const execute = (ticket: string): Promise<ApprovalResponse> =>
      gate.handle({ kind: "execute", run: run!, ticket });
    return { launch, review, prepare, execute };
  };
  it("审核通过只返回人工票据，重复提交和本机降级均被拒绝", async () => {
    const { launch, review, prepare, execute } = await setup();
    expect((await prepare({ command: "node -v" }, "terminal_execute")).success).toBe(false);
    expect((await prepare({ path: "b.test.js" })).success).toBe(false);
    const [a, b] = await Promise.all([prepare(), prepare()]);
    expect(b.success).toBe(false);
    expect(a.log).toMatchObject({ decision: "manual", advice: "approved", reviews: 1 });
    expect(review).toHaveBeenCalledOnce();
    expect(JSON.stringify(review.mock.calls)).not.toContain("// fixture");
    expect(launch).not.toHaveBeenCalled();
    await Promise.all([execute(a.ticket!), execute(a.ticket!)]);
    expect(launch).toHaveBeenCalledOnce();
    expect((await prepare()).success).toBe(false);
  });
  it("未选测试、禁止执行时均不发起审核", async () => {
    const { prepare, review } = await setup({ test: undefined });
    expect((await prepare()).success).toBe(false);
    expect(review).not.toHaveBeenCalled();
  });
  it("明确限制优先于勾选", async () => {
    const { prepare, review } = await setup({ intent: "先别运行" });
    expect((await prepare()).success).toBe(false);
    expect(review).not.toHaveBeenCalled();
  });
  it("Debug 仅人工，撤销或过期不启动", async () => {
    vi.useFakeTimers();
    const { prepare, review, launch, execute } = await setup({ mode: "debug", policy: "manual" });
    const { ticket } = await prepare();
    expect(ticket).toBeTruthy();
    expect(review).not.toHaveBeenCalled();
    vi.advanceTimersByTime(301000);
    expect((await execute(ticket!)).success).toBe(false);
    expect(launch).not.toHaveBeenCalled();
  });
  it("审核超时无自动执行，仍需要用户决定", async () => {
    vi.useFakeTimers();
    const { prepare, review, launch } = await setup();
    review.mockImplementationOnce(() => new Promise(() => {}));
    const result = prepare();
    await vi.advanceTimersByTimeAsync(15100);
    expect((await result).log).toMatchObject({ decision: "manual", advice: "manual", reviews: 1 });
    expect(launch).not.toHaveBeenCalled();
  });
  it("审核期间更新输入后旧许可无效", async () => {
    const { prepare, review, launch } = await setup();
    review.mockImplementationOnce(async () => {
      writeFileSync(join(root, file), "changed");
      return { decision: "approved", reason: "within" };
    });
    expect((await prepare()).ticket).toBeUndefined();
    expect(launch).not.toHaveBeenCalled();
  });
});

describe.skipIf(process.platform === "win32")("C4 · 演练和本机自动审批", () => {
  function scenario(trial = false): {
    test: TestScope;
    launch: MockInstance<typeof runner.runTest>;
    review: Mock<() => Promise<ReviewResult>>;
    confirmSelection: Mock<() => Promise<boolean>>;
    available: Mock<() => boolean>;
    gate: AgentApprovals;
    start: (options?: Partial<ApprovalTask>) => Promise<string | undefined>;
    prepare: (run: string, name?: string) => Promise<ApprovalResponse>;
    execute: (run: string, ticket: string) => Promise<ApprovalResponse>;
  } {
    const test = { ...runner.snapshot(root, file).scope, review: true, rehearsal: true };
    const task: ApprovalTask = {
      root,
      intent: "请运行所选测试",
      target: "model-1",
      conversation: "c",
      message: "m",
      mode: "agent",
      files: [],
      policy: "review",
      test,
    };
    const confirmSelection = vi.fn(async () => true);
    const launch = vi.spyOn(runner, "runTest").mockResolvedValue({ success: true });
    const review = vi
      .fn<() => Promise<ReviewResult>>()
      .mockResolvedValue({ decision: "approved", reason: "范围一致" });
    const available = vi.fn(() => true);
    vi.spyOn(runner, "previewTest").mockImplementation(
      async (dir, name) => runner.snapshot(dir, name).scope,
    );
    const gate = new AgentApprovals({
      trialEnabled: () => trial,
      root: () => root,
      available,
      review,
      confirmSelection,
      plan: vi.fn(),
      command: vi.fn(),
      changed: vi.fn(),
    });
    const start = async (opts: Partial<ApprovalTask> = {}): Promise<string | undefined> =>
      (await gate.handle({ kind: "start", task: { ...task, ...opts } })).run;
    const prepare = (run: string, name = "isolated_test"): Promise<ApprovalResponse> =>
      gate.handle({ kind: "prepare", run, call: crypto.randomUUID(), name, args: {} });
    const execute = (run: string, ticket: string): Promise<ApprovalResponse> =>
      gate.handle({ kind: "execute", run, ticket });
    return { test, launch, review, confirmSelection, gate, available, start, prepare, execute };
  }
  it("不合资格和未确认的任务不生成会话，不发起审核", async () => {
    const { start, confirmSelection, review, launch, test } = scenario();
    for (const change of [
      { mode: "debug" as const, policy: "manual" as const },
      { files: ["note.ts"] },
      { intent: "不要执行" },
      { intent: "仅分析，看看数字对不对" },
      { intent: "请勿运行测试" },
      { test: { ...test, review: false } },
      { test: { ...test, digest: "old" } },
    ])
      expect(await start(change)).toBeUndefined();
    expect(confirmSelection).not.toHaveBeenCalled();
    confirmSelection.mockResolvedValueOnce(false);
    expect(await start()).toBeUndefined();
    confirmSelection.mockImplementationOnce(async () => {
      writeFileSync(join(root, file), "// edited");
      return true;
    });
    expect(await start()).toBeUndefined();
    expect(review).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });
  it("演练通过仍只签发人工许可，限一个测试，不授权文件和命令", async () => {
    const { start, prepare, execute, gate, review, launch } = scenario();
    const run = (await start())!;
    expect((await prepare(run, "terminal_execute")).success).toBe(false);
    expect((await prepare(run, "workspace_writeFile")).success).toBe(false);
    const result = await prepare(run);
    expect(result.log).toMatchObject({
      rehearsalResult: "eligible",
      decision: "manual",
      reviews: 1,
    });
    expect(result.ticket).toBeTruthy();
    expect(launch).not.toHaveBeenCalled();
    await gate.handle({ kind: "reject", run, ticket: result.ticket! });
    expect((await execute(run, result.ticket!)).success).toBe(false);
    expect((await prepare(run)).success).toBe(false);
    expect(review).toHaveBeenCalledOnce();
    expect(launch).not.toHaveBeenCalled();
  });
  it("审核拒绝无许可，有疑问和超时只能转人工", async () => {
    vi.useFakeTimers();
    const { start, prepare, review, launch } = scenario();
    for (const decision of ["denied", "manual"] as const) {
      review.mockResolvedValueOnce({ decision, reason: "测试" });
      const result = await prepare((await start())!);
      expect(result.log?.rehearsalResult).toBe(decision);
      expect(!!result.ticket).toBe(decision === "manual");
    }
    review.mockImplementationOnce(() => new Promise(() => {}));
    const delayed = prepare((await start())!);
    await vi.advanceTimersByTimeAsync(15001);
    expect((await delayed).log).toMatchObject({
      decision: "manual",
      rehearsalResult: "manual",
      reason: "审核超时，未执行",
    });
    expect(launch).not.toHaveBeenCalled();
  });
  it("从发送确认起计 5 分钟，切换账号、睡眠或过期后旧许可不能启动", async () => {
    vi.useFakeTimers();
    const { start, prepare, execute, gate, available, launch } = scenario();
    for (const reason of ["sleep", "expiry", "account"]) {
      const run = (await start())!;
      vi.advanceTimersByTime(295000);
      const { ticket } = await prepare(run);
      expect(ticket).toBeTruthy();
      if (reason === "expiry") vi.advanceTimersByTime(5001);
      if (reason === "sleep") gate.suspend();
      if (reason === "account") {
        available.mockReturnValue(false);
        gate.checkTarget();
        available.mockReturnValue(true);
      }
      expect((await execute(run, ticket!)).success).toBe(false);
    }
    expect(launch).not.toHaveBeenCalled();
  });
  it("50 轮重复申请和撤销时序中，已撤销和迟到结果均不启动", async () => {
    const { start, prepare, execute, gate, review, launch } = scenario();
    for (let i = 0; i < 50; i++) {
      const run = (await start({ message: "m" + i }))!;
      if (i % 2 === 0)
        review.mockImplementationOnce(async () => {
          gate.cancel();
          return { decision: "approved", reason: "迟到" };
        });
      const [first, second] = await Promise.all([prepare(run), prepare(run)]);
      expect(second.ticket).toBeUndefined();
      if (i % 2 === 0) expect(first.ticket).toBeUndefined();
      else {
        expect(first.ticket).toBeTruthy();
        gate.cancel();
        expect((await execute(run, first.ticket!)).success).toBe(false);
      }
    }
    expect(review).toHaveBeenCalledTimes(50);
    expect(launch).not.toHaveBeenCalled();
  });

  it("未开放试用、混用演练、明确限制和取消均不颁发自动许可", async () => {
    const off = scenario();
    const test = { ...off.test, rehearsal: false, autoRun: true };
    expect(await off.start({ test })).toBeUndefined();
    expect(off.confirmSelection).not.toHaveBeenCalled();
    const { start, confirmSelection, review, launch } = scenario(true);
    for (const changes of [
      { test: { ...test, rehearsal: true } },
      { files: ["one.ts"] },
      { test: { ...test, review: false } },
      { intent: "只分析" },
      { intent: "请先修复再跑测试" },
      { intent: "等我确认后运行" },
      { intent: "不运行测试" },
      { policy: "manual" as const },
      { mode: "debug" as const },
    ]) {
      expect(await start({ test, ...changes })).toBeUndefined();
    }
    expect(confirmSelection).not.toHaveBeenCalled();
    confirmSelection.mockResolvedValueOnce(false);
    expect(await start({ test })).toBeUndefined();
    expect(launch).not.toHaveBeenCalled();
    expect(review).not.toHaveBeenCalled();
  });
  it("已开启试用也不能升级原有审核建议、演练或不确定结论", async () => {
    const { start, prepare, review, test, launch } = scenario(true);
    for (const choice of [{ ...test, rehearsal: false }, test]) {
      const r = await prepare((await start({ test: choice }))!);
      expect(r.log).toMatchObject({ decision: "manual", automatic: false });
    }
    const auto = { ...test, rehearsal: false, autoRun: true };
    for (const decision of ["denied", "manual"] as const) {
      review.mockResolvedValueOnce({ decision, reason: "测试" });
      const result = await prepare((await start({ test: auto }))!);
      expect(result.log).toMatchObject({ decision, automatic: false });
      expect(!!result.ticket).toBe(decision === "manual");
    }
    review.mockRejectedValueOnce(new Error("服务不可用"));
    expect((await prepare((await start({ test: auto }))!)).log).toMatchObject({
      decision: "manual",
      automatic: false,
    });
    expect(launch).not.toHaveBeenCalled();
  });
  it("自动申请只接受单个无参数测试，重复申请和重复消费不会新增启动", async () => {
    const { gate, start, prepare, execute, test, launch, review } = scenario(true);
    const run = (await start({ test: { ...test, rehearsal: false, autoRun: true } }))!;
    expect(
      (
        await gate.handle({
          kind: "prepare",
          run,
          call: "args",
          name: "isolated_test",
          args: { path: "x.test.mjs" },
        })
      ).ticket,
    ).toBeUndefined();
    expect((await prepare(run, "workspace_writeFile")).success).toBe(false);
    expect((await prepare(run, "terminal_execute")).success).toBe(false);
    const r = await prepare(run);
    expect(r.log).toMatchObject({ decision: "approved", advice: "approved", automatic: true });
    expect((await prepare(run)).success).toBe(false);
    const results = await Promise.all([execute(run, r.ticket!), execute(run, r.ticket!)]);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(review).toHaveBeenCalledTimes(1);
  });
  it("到期、停用、睡眠、超时或审核中改文件不能自动启动", async () => {
    vi.useFakeTimers();
    const { gate, start, prepare, execute, test, launch, review } = scenario(true);
    const choice = { test: { ...test, rehearsal: false, autoRun: true } };
    for (const stop of [
      () => gate.suspend(),
      () => gate.disableTrial(),
      () => vi.advanceTimersByTime(300000),
    ]) {
      const run = (await start(choice))!;
      const ticket = (await prepare(run)).ticket!;
      expect(ticket).toBeTruthy();
      stop();
      expect((await execute(run, ticket)).success).toBe(false);
    }
    review.mockImplementationOnce(() => new Promise(() => {}));
    const delayed = prepare((await start(choice))!);
    await vi.advanceTimersByTimeAsync(15001);
    expect((await delayed).log).toMatchObject({ automatic: false, decision: "manual" });
    review.mockImplementationOnce(async () => {
      writeFileSync(join(root, file), "// edited");
      return { decision: "approved", reason: "已变化" };
    });
    expect((await prepare((await start(choice))!)).ticket).toBeUndefined();
    expect(launch).not.toHaveBeenCalled();
  });
  it("50 轮 C4-B 交错撤销和重复消费，撤销后零启动，授权最多执行一次", async () => {
    const { gate, start, prepare, execute, test, launch, review } = scenario(true);
    for (let i = 0; i < 50; i++) {
      const run = (await start({
        test: { ...test, rehearsal: false, autoRun: true },
        message: "b" + i,
      }))!;
      if (i % 3 === 0)
        review.mockImplementationOnce(async () => {
          gate.disableTrial();
          return { decision: "approved", reason: "迟到" };
        });
      const [first, second] = await Promise.all([prepare(run), prepare(run)]);
      expect(second.ticket).toBeUndefined();
      if (i % 3 === 0) {
        expect(first.ticket).toBeUndefined();
        continue;
      }
      if (i % 3 === 1) gate.cancel();
      const pair = await Promise.all([execute(run, first.ticket!), execute(run, first.ticket!)]);
      expect(pair.filter((r) => r.success)).toHaveLength(i % 3 === 1 ? 0 : 1);
    }
    expect(launch).toHaveBeenCalledTimes(16);
    expect(review).toHaveBeenCalledTimes(50);
  });
});
