import { afterEach, beforeEach, it, expect, vi } from "vitest";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planCommand, runCommand } from "../../../main/security/managedCommand";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mc-process-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const limits = { timeoutMs: 5000, graceMs: 150, maxBytes: 2048 };
function prepare(source: string): ReturnType<typeof planCommand> {
  writeFileSync(join(root, "task.cjs"), source);
  return planCommand(process.execPath, ["task.cjs", "single argument"], root, root, {
    SSH_AUTH_SOCK: "fake",
    GPG_AGENT_INFO: "fake",
  });
}
it("observes only changes during the run and captures actual argv and exit", async () => {
  mkdirSync(join(root, ".git"));
  writeFileSync(join(root, "prior.txt"), "prior");
  const plan = prepare(
    'require("fs").writeFileSync("new.txt","ok"); console.log(process.argv[2],process.env.SSH_AUTH_SOCK,process.env.GPG_AGENT_INFO);',
  );
  const result = await runCommand(plan, new AbortController().signal, limits);
  expect(result).toMatchObject({
    success: true,
    execution: { state: "finished", code: 0, changed: ["新增 new.txt"] },
    data: { stdout: "single argument undefined undefined\n" },
  });
});
it("keeps a nonzero exit distinct from a stop", async () => {
  const result = await runCommand(prepare("process.exit(7)"), new AbortController().signal, limits);
  expect(result).toMatchObject({ success: false, execution: { state: "finished", code: 7 } });
});
it("consumes one combined byte budget for stderr and stdout", async () => {
  const result = await runCommand(
    prepare(
      'console.error("x".repeat(1500));console.log("y".repeat(1500));setInterval(()=>{},500)',
    ),
    new AbortController().signal,
    limits,
  );
  expect(result).toMatchObject({ success: false, execution: { reason: "limit", bytes: 2048 } });
});
it("times out a running process", async () => {
  const result = await runCommand(
    prepare("setInterval(()=>{},500)"),
    new AbortController().signal,
    { ...limits, timeoutMs: 200 },
  );
  expect(result).toMatchObject({
    success: false,
    execution: { reason: "timeout", state: process.platform === "win32" ? "unknown" : "stopped" },
  });
});
it("never starts after revocation or replacement of the working directory", async () => {
  const plan = prepare('require("fs").writeFileSync("started","yes")');
  const controller = new AbortController();
  controller.abort();
  expect((await runCommand(plan, controller.signal)).execution?.state).toBe("notStarted");
  renameSync(root, root + "-prior");
  try {
    mkdirSync(root);
    expect((await runCommand(plan, new AbortController().signal)).execution?.state).toBe(
      "notStarted",
    );
    expect(existsSync(join(root + "-prior", "started"))).toBe(false);
  } finally {
    rmSync(root + "-prior", { recursive: true, force: true });
  }
});
it.skipIf(process.platform === "win32")(
  "stops a group including a child that delays shutdown",
  async () => {
    const child = join(root, "child.cjs");
    writeFileSync(
      child,
      'process.on("SIGTERM",()=>{});require("fs").writeFileSync("ready",String(process.pid));setInterval(()=>{},500)',
    );
    const controller = new AbortController();
    const running = runCommand(
      prepare(
        'require("child_process").spawn(process.execPath,["child.cjs"],{stdio:"ignore"});setInterval(()=>{},500)',
      ),
      controller.signal,
      limits,
    );
    await vi.waitFor(() => expect(existsSync(join(root, "ready"))).toBe(true), { timeout: 3000 });
    const pid = Number(readFileSync(join(root, "ready"), "utf8"));
    controller.abort();
    expect(await running).toMatchObject({
      success: false,
      execution: { reason: "cancel", state: "stopped" },
    });
    expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
  },
);
