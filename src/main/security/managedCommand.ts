import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  protectedFile,
  type ApprovalResponse,
  type CommandPreview,
  type CommandSummary,
} from "../../shared/agentPermissions";

export interface CommandPlan {
  preview: CommandPreview;
  env: Record<string, string>;
  root: string;
  identity: string;
}

function identity(preview: CommandPreview, root: string): string {
  return JSON.stringify(
    [root, preview.cwd, preview.program].map((p, i) => {
      const stat = fs.statSync(p, { bigint: true });
      if (i === 2 ? !stat.isFile() : !stat.isDirectory()) throw Error("命令或目录已失效");
      return [
        fs.realpathSync(p),
        String(stat.dev),
        String(stat.ino),
        i === 2 ? String(stat.ctimeNs) : "",
      ];
    }),
  );
}

export function planCommand(
  cmd: string,
  args: string[],
  cwd: string,
  root: string,
  safeEnv: Record<string, string>,
): CommandPlan {
  const env = { ...safeEnv, PWD: cwd } as Record<string, string>;
  for (const key of ["SSH_AUTH_SOCK", "GPG_AGENT_INFO", "OLDPWD"]) delete env[key];
  const dirs = (env.PATH || "").split(path.delimiter).filter((dir) => path.isAbsolute(dir));
  env.PATH = dirs.join(path.delimiter);
  const names =
    process.platform === "win32" && !path.extname(cmd) ? [cmd + ".exe", cmd + ".com"] : [cmd];
  for (const dir of path.basename(cmd) === cmd ? dirs : [cwd]) {
    for (const name of names) {
      const program = path.resolve(dir, name);
      try {
        fs.accessSync(program, fs.constants.X_OK);
        const preview = { program, args, cwd };
        return { preview, root, env, identity: identity(preview, root) };
      } catch {
        /* Try the next absolute PATH entry. */
      }
    }
  }
  throw Error("找不到可执行程序，请检查命令与 PATH");
}

// Metadata only. Do not invoke git (which can run project-specific helpers) or read file bodies.
async function sample(
  root: string,
  signal?: AbortSignal,
): Promise<{ files: Map<string, string>; partial: boolean; incomplete: boolean }> {
  const files = new Map<string, string>();
  const deadline = performance.now() + 120;
  let left = 1500;
  let partial = false;
  let incomplete = false;
  const queue = [""];
  try {
    while (queue.length) {
      const parent = queue.shift()!;
      const dir = path.join(root, parent);
      if ((await fs.promises.lstat(dir)).isSymbolicLink()) {
        partial = true;
        continue;
      }
      for await (const entry of await fs.promises.opendir(dir)) {
        if (--left < 0 || performance.now() > deadline || signal?.aborted)
          return { files, partial: true, incomplete: true };
        const key = path.join(parent, entry.name);
        if (
          entry.name.startsWith(".") ||
          entry.name === "node_modules" ||
          protectedFile(key) ||
          entry.isSymbolicLink()
        ) {
          partial = true;
          continue;
        }
        if (entry.isDirectory()) queue.push(key);
        if (entry.isFile()) {
          const stat = await fs.promises.lstat(path.join(root, key));
          files.set(key, [stat.ino, stat.mtimeMs, stat.ctimeMs, stat.size].join("/"));
        }
      }
    }
  } catch {
    incomplete = partial = true;
  }
  return { files, partial, incomplete };
}

type End = Pick<CommandSummary, "reason" | "state" | "signal" | "code" | "bytes">;
type Result = End & { stdout: string; stderr: string };
interface Limits {
  timeoutMs: number;
  maxBytes: number;
  graceMs: number;
}
const defaults: Limits = { timeoutMs: 60000, maxBytes: 1024 * 1024, graceMs: 800 };
const noStart: Result = {
  reason: "startup",
  state: "notStarted",
  signal: null,
  code: null,
  bytes: 0,
  stdout: "",
  stderr: "",
};

// A new POSIX process group belongs only to this launch. Never target process names or
// a group once it has disappeared. A detached descendant may leave this group.
function supervise(plan: CommandPlan, signal: AbortSignal, limits: Limits): Promise<Result> {
  return new Promise((resolve) => {
    const posix = process.platform !== "win32";
    const { program, args, cwd } = plan.preview;
    const child = spawn(program, args, {
      cwd,
      env: plan.env,
      shell: false,
      windowsHide: true,
      detached: posix,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const pid = child.pid;
    let reason: End["reason"] = "exit";
    let code: number | null = null;
    let termination: string | null = null;
    let done = false,
      closed = false,
      exited = false,
      gone = false;
    let escalation: NodeJS.Timeout | undefined, deadline: NodeJS.Timeout | undefined;
    const stdout: Buffer[] = [],
      stderr: Buffer[] = [];
    let bytes = 0;

    function finish(state: End["state"]): void {
      if (done) return;
      done = true;
      clearInterval(poll);
      clearTimeout(timeout);
      clearTimeout(escalation);
      clearTimeout(deadline);
      signal.removeEventListener("abort", abort);
      child.stdout.destroy();
      child.stderr.destroy();
      if (!exited) child.unref();
      resolve({
        state,
        reason,
        code,
        signal: termination,
        bytes,
        stdout: Buffer.concat(stdout).toString(),
        stderr: Buffer.concat(stderr).toString(),
      });
    }
    function groupAlive(): boolean {
      if (!pid || gone) return false;
      if (!posix) return !exited;
      try {
        process.kill(-pid, 0);
        return true;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ESRCH") gone = true;
        return !gone;
      }
    }
    function send(sig: NodeJS.Signals): void {
      if (!pid || !groupAlive()) return;
      try {
        if (posix) process.kill(-pid, sig);
        else child.kill(sig);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ESRCH") gone = true;
      }
    }
    function check(): void {
      if (done || !exited || groupAlive() || !closed) return;
      finish(reason === "exit" ? "finished" : posix ? "stopped" : "unknown");
    }
    function stop(why: End["reason"]): void {
      if (done || reason !== "exit") return;
      reason = why;
      send("SIGTERM");
      escalation = setTimeout(() => send("SIGKILL"), limits.graceMs);
      deadline = setTimeout(() => finish("unknown"), limits.graceMs + 1800);
      check();
    }
    const abort = (): void => stop(signal.reason === "scope" ? "scope" : "cancel");
    const poll = setInterval(check, 40);
    const timeout = setTimeout(() => stop("timeout"), limits.timeoutMs);
    signal.addEventListener("abort", abort, { once: true });
    function append(target: Buffer[], data: Buffer): void {
      if (done || reason === "limit") return;
      const n = Math.min(data.length, limits.maxBytes - bytes);
      if (n) target.push(data.subarray(0, n));
      bytes += n;
      if (n < data.length) stop("limit");
    }
    child.stdout.on("data", (data) => append(stdout, data));
    child.stderr.on("data", (data) => append(stderr, data));
    child.on("error", () => {
      if (!pid) {
        reason = "startup";
        finish("notStarted");
      } else stop("startup");
    });
    child.once("exit", (rc, sig) => {
      code = rc;
      termination = sig;
      exited = true;
      check();
    });
    child.once("close", () => {
      closed = true;
      check();
    });
    if (signal.aborted) abort();
  });
}

export async function runCommand(
  plan: CommandPlan,
  signal: AbortSignal,
  limits = defaults,
): Promise<ApprovalResponse> {
  const start = performance.now();
  const before = await sample(plan.root, signal);
  let result = noStart;
  try {
    if (signal.aborted)
      result = { ...noStart, reason: signal.reason === "scope" ? "scope" : "cancel" };
    else if (plan.identity === identity(plan.preview, plan.root))
      result = await supervise(plan, signal, limits);
  } catch {
    /* Invalid executable, directory or spawn. Never retry. */
  }
  const { stdout, stderr, ...end } = result;
  const after = end.state === "notStarted" ? before : await sample(plan.root);
  const changed: string[] = [];
  for (const [name, stamp] of after.files) {
    const previous = before.files.get(name);
    if (previous !== stamp && (previous || !before.incomplete))
      changed.push((previous ? "变动 " : "新增 ") + name);
  }
  if (!after.incomplete)
    for (const name of before.files.keys())
      if (!after.files.has(name)) changed.push("移除 " + name);
  const execution: CommandSummary = {
    ...end,
    elapsedMs: Math.round(performance.now() - start),
    changed: changed.slice(0, 12),
    partial: before.partial || after.partial || changed.length > 12,
  };
  const success = end.state === "finished" && end.code === 0 && end.reason === "exit";
  const error =
    end.state === "unknown"
      ? "未能确认停止，请检查本机进程"
      : end.state === "notStarted"
        ? "命令未启动，授权已撤销或程序与目录已失效"
        : {
            timeout: "命令超时",
            limit: "命令输出超限",
            scope: "项目或供应商已变更",
            cancel: "本机命令已停止",
            startup: "命令执行异常",
            exit: "命令退出 " + (end.signal ?? end.code),
          }[end.reason];
  return { success, execution, data: { stdout, stderr }, error: success ? undefined : error };
}
