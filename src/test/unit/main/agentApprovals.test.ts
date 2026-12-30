import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { planCommand } from "../../../main/security/managedCommand";
import { AgentApprovals } from "../../../main/security/agentApprovals";
import {
  reviewInput,
  reviewFile,
  parseDecision,
  type ReviewResult,
} from "../../../main/security/fileReview";
import type { ApprovalTask, ApprovalResponse } from "../../../shared/agentPermissions";
import type { AIProvider } from "../../../shared/types/ai";
let root: string, file: string, task: ApprovalTask, gate: AgentApprovals, run: string;
const src = "const a=1;\nconst b=2;\nconst c=3;\nconst d=4;\nconst e=5;\n";
const text = src.replace("a=1", "a=7");
const review = vi.fn<() => Promise<ReviewResult>>();
const command = vi.fn(async () => ({ success: true }));
let available = true;
let count = 0;
async function start(overrides: Partial<ApprovalTask> = {}): Promise<ApprovalResponse> {
  const r = await gate.handle({ kind: "start", task: { ...task, ...overrides } });
  if (r.run) run = r.run;
  return r;
}
function prepare(path = "a.ts", content = text): Promise<ApprovalResponse> {
  return gate.handle({
    kind: "prepare",
    run,
    call: String(++count),
    name: "workspace_writeFile",
    args: { path, content },
  });
}
function execute(r: ApprovalResponse, content = text): Promise<ApprovalResponse> {
  return gate.handle({
    kind: "execute",
    run,
    ticket: r.ticket!,
    original: r.snapshot?.original,
    encoding: r.snapshot?.encoding,
    content,
  });
}
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "mc-approve-"));
  file = join(root, "a.ts");
  writeFileSync(file, src);
  available = true;
  review.mockReset().mockResolvedValue({ decision: "approved", reason: "ok" });
  command.mockClear();
  task = {
    root,
    conversation: "c",
    message: "m",
    mode: "agent",
    policy: "review",
    files: ["a.ts"],
    intent: "change a",
    target: "only",
  };
  gate = new AgentApprovals({
    root: () => root,
    available: () => available,
    review,
    plan: (_, cwd, root) => planCommand(process.execPath, ["-v"], cwd, root, {}),
    command,
    changed: vi.fn(),
  });
  await start();
});
afterEach(() => {
  gate.cancel();
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});
it("审核通过后只能写一次，重新检查实时内容", async () => {
  const r = await prepare();
  expect(r.log?.decision).toBe("approved");
  expect(readFileSync(file, "utf8")).toBe(src);
  expect((await execute(r)).success).toBe(true);
  expect((await execute(r)).success).toBe(false);
  expect(readFileSync(file, "utf8")).toBe(text);
});
it.each(["file", "content", "project", "account", "expired", "cancel", "new task"])(
  "批准后失效 · %s",
  async (reason) => {
    const r = await prepare();
    const original = root;
    if (reason === "file") writeFileSync(file, "external");
    if (reason === "project") root = join(root, "test");
    if (reason === "account") available = false;
    if (reason === "expired") {
      vi.useFakeTimers();
      vi.advanceTimersByTime(301000);
    }
    if (reason === "cancel") gate.cancel();
    if (reason === "new task") await start({ message: "m2" });
    const response = await execute(r, reason === "content" ? "other" : text);
    root = original;
    expect(response.success).toBe(false);
    expect(readFileSync(file, "utf8")).toBe(reason === "file" ? "external" : src);
  },
);
it("同名文件、配置、新建和大幅替换都需要人工审批", async () => {
  mkdirSync(join(root, "dir"));
  writeFileSync(join(root, "dir/a.ts"), src);
  writeFileSync(join(root, "build.config.ts"), src);
  await start({ files: ["a.ts", "build.config.ts", "new.ts"] });
  for (const name of ["dir/a.ts", "build.config.ts", "new.ts", "a.ts"]) {
    const r = await prepare(name, name === "a.ts" ? "all" : text);
    expect(r.log?.decision).toBe("manual");
    await gate.handle({ kind: "reject", run, ticket: r.ticket! });
  }
  expect(review).not.toHaveBeenCalled();
});
it("未勾选、敏感路径、越界、非法模式", async () => {
  await start({ files: [] });
  for (const path of ["../other.ts", ".env"]) expect((await prepare(path)).success).toBe(false);
  expect((await prepare()).log?.decision).toBe("manual");
  expect((await start({ mode: "debug" })).success).toBe(false);
  expect((await start({ files: ["1", "2", "3", "4"] })).success).toBe(false);
  expect(review).not.toHaveBeenCalled();
});
it("审核拒绝不可重试，临时失败退回人工", async () => {
  review.mockResolvedValueOnce({ decision: "denied", reason: "out" });
  expect((await prepare()).ticket).toBeUndefined();
  expect((await prepare("a.ts", src + "// x")).success).toBe(false);
  expect(review).toHaveBeenCalledTimes(1);
  await start();
  review.mockRejectedValueOnce(new Error("offline"));
  expect((await prepare()).log?.decision).toBe("manual");
});
it("停止与超时后均不能自动执行", async () => {
  vi.useFakeTimers();
  review.mockImplementation(() => new Promise(() => {}));
  const wait = prepare();
  await vi.advanceTimersByTimeAsync(15001);
  expect((await wait).log?.reason).toContain("超时");
  await start();
  const stop = prepare();
  gate.cancel();
  expect((await stop).ticket).toBeUndefined();
  expect(readFileSync(file, "utf8")).toBe(src);
});
it("每轮最多 5 次审核，累计删除比例按最初版本计算", async () => {
  for (let i = 0; i < 5; i++) {
    const val = src.replace("a=1", "a=" + (10 + i));
    const r = await prepare("a.ts", val);
    expect((await execute(r, val)).success).toBe(true);
  }
  expect((await prepare()).log?.reason).toContain("次数");
  expect(review).toHaveBeenCalledTimes(5);
  expect(reviewInput("change", "a.ts", src, text, text.replace("b=2", "b=8"))).toContain("30%");
});
it.each(["agent", "debug"] as const)("命令逐次人工审批 · %s", async (mode) => {
  if (mode === "debug") {
    await start({ mode, policy: "manual" });
    expect((await prepare()).success).toBe(false);
  }
  const r = await gate.handle({
    kind: "prepare",
    run,
    call: "t",
    name: "terminal_execute",
    args: { command: "node -v" },
  });
  expect(r.log?.decision).toBe("manual");
  expect(command).not.toHaveBeenCalled();
  await execute(r);
  await execute(r);
  expect(command).toHaveBeenCalledTimes(1);
  expect(command).toHaveBeenCalledWith(
    expect.objectContaining({ preview: { program: process.execPath, cwd: root, args: ["-v"] } }),
    expect.any(AbortSignal),
  );
  expect(review).not.toHaveBeenCalled();
});
it("隔离审核等待完整回调，拒绝额外字段、工具或非 JSON，敏感变更不出站", async () => {
  const input = reviewInput("change", "a.ts", src, src, text);
  if (typeof input === "string") throw Error(input);
  expect(input.changes).toHaveLength(2);
  expect(typeof reviewInput("change", "a.ts", src, src, src + "const password='x';")).toBe(
    "string",
  );
  const provider: Pick<AIProvider, "chatStream"> = {
    chatStream: async (messages, cb) => {
      expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
      setTimeout(() => cb.onComplete('{"decision":"approve","reason":"within_scope"}'), 10);
    },
  };
  expect(
    (await reviewFile(provider as AIProvider, input, new AbortController().signal)).decision,
  ).toBe("approved");
  for (const raw of ['{"decision":"approve","reason":"within_scope","tools":[]}', "yes", "{}"])
    expect(parseDecision(raw).decision).toBe("manual");
});

const allowed = '{"decision":"approve","reason":"within_scope"}';
const rejected = '{"decision":"deny","reason":"out_of_scope"}';
it.each([
  [allowed, "approved"],
  ['{ "reason" : "within_scope",\n"decision" : "approve" }', "approved"],
  ["```json\r\n" + rejected + "\r\n```", "denied"],
  ["```JSON\n" + allowed + "\n```", "approved"],
  ['```\n{"decision":"deny","reason":"unsafe"}\n```', "denied"],
  ['{"decision":"ask","reason":"uncertain"}', "manual"],
])("审核只接受完整的约定组合 %s", (response, decision) => {
  expect(parseDecision(response).decision).toBe(decision);
});
it.each([
  "",
  "approve",
  "说明\n" + allowed,
  allowed + "\n不同意",
  rejected + allowed,
  "```json\n" + allowed,
  "```json\n" + allowed + "\n```\n```json\n" + rejected + "\n```",
  "```js\n" + allowed + "\n```",
  allowed.slice(0, -1),
  "[" + allowed + "]",
  '{"decision":"deny","decision":"approve","reason":"within_scope"}',
  '{"reason":"unsafe","decision":"approve","reason":"within_scope"}',
  '{"decision":"approve","reason":"unsafe"}',
  '{"decision":"approve","reason":"within_scope","note":"ok"}',
  '{"decision":"approve","reason":"within_scope","tools":[]}',
  '{"decision":"approve",\u00a0"reason":"within_scope"}',
])("歧义、缺失或混入解释一律转人工 %s", (response) => {
  expect(parseDecision(response).decision).toBe("manual");
});
it("不完整流即使已有通过字样也只转人工，不追加调用", async () => {
  const input = reviewInput("change", "a.ts", src, src, text);
  if (typeof input === "string") throw Error(input);
  const chatStream = vi.fn<AIProvider["chatStream"]>(async (messages, callbacks) => {
    expect(messages[0].content).toContain(rejected);
    expect(messages[0].content).toContain(allowed);
    callbacks.onToken(allowed);
    callbacks.onIncomplete?.();
    callbacks.onComplete(allowed);
  });
  const decision = await reviewFile(
    { chatStream } as unknown as AIProvider,
    input,
    new AbortController().signal,
  );
  expect(decision.decision).toBe("manual");
  expect(chatStream).toHaveBeenCalledTimes(1);
});

it("失效供应商终止当前运行，清理前不能重开或重放", async () => {
  let finish!: () => void;
  command.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ success: false });
      }),
  );
  const prepared = await gate.handle({
    kind: "prepare",
    run,
    call: "once",
    name: "terminal_execute",
    args: { command: "node -v" },
  });
  const running = execute(prepared);
  const signal = (command.mock.calls[0] as unknown as [unknown, AbortSignal])[1];
  expect(signal.aborted).toBe(false);
  available = false;
  gate.checkTarget();
  expect(signal.aborted).toBe(true);
  available = true;
  expect((await start()).success).toBe(false);
  expect((await execute(prepared)).success).toBe(false);
  finish();
  await running;
  expect(command).toHaveBeenCalledTimes(1);
  expect((await start()).success).toBe(true);
});
it("撤销待运行许可后零启动", async () => {
  const prepared = await gate.handle({
    kind: "prepare",
    run,
    call: "once",
    name: "terminal_execute",
    args: { command: "node -v" },
  });
  expect(prepared.log?.preview?.args).toEqual(["-v"]);
  gate.cancel();
  expect((await execute(prepared)).success).toBe(false);
  expect(command).not.toHaveBeenCalled();
});
