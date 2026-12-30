import { createHash } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import {
  validTestPath,
  type TestScope,
  type TestResult,
  type ApprovalResponse,
} from "../../shared/agentPermissions";

import { acquireTrial, hasLease, recoveryMessage, enrolled, recoverTrial } from "./localTrial";

const runtime = path.resolve(__dirname, "../../../../out/mac-isolation-v1");
const pinned = {
  helper: "a3694354a09907910ba75dd10074829d9f101239487ca1f9287814f4219cf365",
  base: "c49118d9ecc46e3a99fcccfc2f79ec063a08aa7650dd32bb776edb67d8a3b05b",
  Image: "58510ec110d8e8c56ac47a133168db66cb2a8da9ec2f7066f9927284aaa29cc6",
};
const env = { PATH: "/usr/bin:/bin" };
const limit = 1024 * 1024;
export class TestIssue extends Error {}
const outdated = "输入文件已变化，请重新预览测试范围";
const unavailable = "离线环境未准备好或校验失败。请检查本机隔离组件，不会改在本机运行。";
type Snapshot = { scope: TestScope; files: Map<string, Buffer> };
let active = false;
export function hasActiveTest(): boolean {
  return active;
}

function ordinary(file: string): fs.Stats {
  const s = fs.lstatSync(file);
  if (
    !s.isFile() ||
    s.nlink !== 1 ||
    s.uid !== process.getuid?.() ||
    fs.realpathSync(file) !== file
  )
    throw new TestIssue("仅支持项目中的普通文件，不接受链接或其他用户的文件");
  return s;
}
export function snapshot(root: string, target: string): Snapshot {
  if (!validTestPath(target))
    throw new TestIssue("请选择项目内的 .test.js、.test.cjs、.test.mjs 或 .test.ts 普通文件");
  const names =
    target === "src/test/unit/utils/lineDiff.test.ts"
      ? [target, "src/renderer/utils/lineDiff.ts", "src/shared/lineDiff.ts"]
      : [target];
  const dir = fs.realpathSync(root);
  if (dir === os.homedir() || dir === path.parse(dir).root)
    throw new TestIssue("请选择具体项目目录");
  const files = new Map<string, Buffer>();
  const hash = createHash("sha256").update(JSON.stringify([pinned, dir, names]));
  let bytes = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    const s = ordinary(file);
    if ((bytes += s.size) > 10 * limit) throw new TestIssue("输入超出 10 MiB 限制");
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const stat = fs.fstatSync(fd);
      if (
        stat.ino !== s.ino ||
        stat.dev !== s.dev ||
        stat.size !== s.size ||
        stat.nlink !== 1 ||
        !stat.isFile()
      )
        throw new TestIssue(outdated);
      const buf = Buffer.alloc(s.size);
      if (fs.readSync(fd, buf, 0, s.size, 0) !== s.size || buf.includes(0))
        throw new TestIssue("文件无法完整读取或包含二进制内容");
      files.set(name, buf);
      hash.update(JSON.stringify([stat.dev, stat.ino, stat.ctimeMs, s.size])).update(buf);
    } finally {
      fs.closeSync(fd);
    }
  }
  return {
    files,
    scope: { path: target, files: names, bytes, digest: hash.digest("hex"), review: false },
  };
}

async function verifyAssets(directory = runtime): Promise<void> {
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new TestIssue("当前仅支持 Apple Silicon Mac 开发版");
  try {
    for (const key of Object.keys(pinned) as (keyof typeof pinned)[]) {
      const file = path.join(directory, key);
      if (ordinary(file).size > 110 * limit) throw Error();
      const hash = createHash("sha256");
      for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
      if (hash.digest("hex") !== pinned[key]) throw Error();
    }
    const helper = path.join(directory, "helper");
    const opts = { env, cwd: directory, timeout: 4000 };
    await promisify(execFile)("/usr/bin/codesign", ["--verify", "--strict", helper], opts);
    await promisify(execFile)(helper, ["--check"], opts);
    const disk = await fs.promises.statfs(directory);
    if (disk.bavail * disk.bsize < 300 * limit)
      throw new TestIssue("临时空间不足，至少需要 300 MiB");
  } catch (e) {
    throw e instanceof TestIssue ? e : new TestIssue(unavailable);
  }
}
export async function checkTrial(recover = false): Promise<void> {
  if (active) throw new TestIssue("请等待当前隔离任务结束");
  if (!enrolled()) throw new TestIssue("本机未开放开发试用");
  if (recover) recoverTrial();
  if (hasLease()) throw new TestIssue(recoveryMessage);
  await verifyAssets();
}
export async function previewTest(root: string, target: string): Promise<TestScope> {
  if (active) throw new TestIssue("已有隔离任务，请等待清理结束");
  if (hasLease()) throw new TestIssue(recoveryMessage);
  const { scope } = snapshot(root, target);
  await verifyAssets();
  return scope;
}

// Linux newc overlay. Only the fixed task and init in the verified base can choose a runner.
function overlay(data: Snapshot): Buffer {
  const chunks: Buffer[] = [];
  const names = new Set<string>(["work"]);
  function add(name: string, content: Buffer, mode = 0o100444): void {
    const parent = path.posix.dirname(name);
    if (parent !== "." && !names.has(parent)) add(parent, Buffer.alloc(0), 0o040555);
    names.add(name);
    const size = Buffer.byteLength(name) + 1;
    const fields = [names.size, mode, 0, 0, 1, 0, content.length, 0, 0, 0, 0, size, 0];
    const head = Buffer.from(
      "070701" + fields.map((n) => n.toString(16).padStart(8, "0")).join("") + name + "\0",
    );
    chunks.push(head, Buffer.alloc(-head.length & 3), content, Buffer.alloc(-content.length & 3));
  }
  add("target", Buffer.from(data.scope.path + "\n"));
  for (const [name, body] of data.files) add("work/" + name, body);
  add("TRAILER!!!", Buffer.alloc(0), 0);
  return Buffer.concat(chunks);
}

type Counts = Pick<TestResult, "outcome" | "total" | "passed" | "failed" | "code">;
const empty = { total: 0, passed: 0, failed: 0, code: null };
export function parseReport(target: string, report: string, code: number): Counts {
  const invalid: Counts = { ...empty, code, outcome: "invalid" };
  try {
    let total: number, passed: number, failed: number;
    if (target.endsWith(".ts")) {
      const value = JSON.parse(report.trim());
      total = value.numTotalTests;
      passed = value.numPassedTests;
      failed = value.numFailedTests;
      if (
        value.success !== (code === 0) ||
        value.testResults?.length !== 1 ||
        value.testResults[0].assertionResults?.length !== total
      )
        return invalid;
    } else {
      const field = (name: string): number => {
        const rows = report.split("\n").filter((x) => x.startsWith("# " + name + " "));
        return rows.length === 1 ? Number(rows[0].split(" ")[2]) : NaN;
      };
      total = field("tests");
      passed = field("pass");
      failed = field("fail");
      if (!/^TAP version 13\r?\n/.test(report)) return invalid;
      // node --test counts an empty file as one passing file-level test.
      if (
        total === 1 &&
        passed === 1 &&
        report
          .split("\n")
          .some(
            (row) =>
              row.startsWith("ok 1 - ") &&
              [target, "./" + target, "/work/" + target].includes(row.slice(7)),
          )
      )
        return { ...empty, code, outcome: "empty" };
    }
    if (
      ![total, passed, failed].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 100000) ||
      passed + failed > total
    )
      return invalid;
    const outcome =
      total === 0
        ? "empty"
        : code !== 0 || failed
          ? "failed"
          : passed === total
            ? "passed"
            : "skipped";
    return { total, passed, failed, code, outcome };
  } catch {
    return invalid;
  }
}

async function boot(
  ram: string,
  target: string,
  signal: AbortSignal,
  track?: (pid: number) => void,
): Promise<Counts & { stopped: boolean }> {
  const directory = path.dirname(ram);
  const child = spawn(path.join(directory, "helper"), [path.join(directory, "Image"), ram], {
    cwd: directory,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolve) => {
    let serial = "",
      events = "",
      ready = false;
    let reason: TestResult["outcome"] | undefined;
    let hard: NodeJS.Timeout | undefined;
    let timer = setTimeout(() => stop("timeout"), 20000);
    function stop(why: TestResult["outcome"]): void {
      if (reason) return;
      reason = why;
      child.kill("SIGTERM");
      hard = setTimeout(() => child.kill("SIGKILL"), 7500);
    }
    const abort = (): void => stop("cancelled");
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    if (child.pid && track) {
      try {
        track(child.pid);
      } catch {
        stop("unknown");
      }
    }
    child.stderr.on("data", (b: Buffer) => {
      events = (events + b.toString()).slice(-4096);
    });
    child.stdout.on("data", (b: Buffer) => {
      if (reason) return;
      serial += b.toString("ascii").replace(/\r/g, "");
      if (serial.length > Math.ceil(limit / 3) * 4 * 1.014 + 256) stop("limit");
      if (!ready && serial.includes("MC_READY\n")) {
        ready = true;
        clearTimeout(timer);
        timer = setTimeout(() => stop("timeout"), 60000);
      }
    });
    child.on("error", () => {
      reason = "unknown";
    });
    child.once("close", (rc) => {
      clearTimeout(timer);
      clearTimeout(hard);
      signal.removeEventListener("abort", abort);
      const stopped = rc === 0 && /^STOPPED (guest|forced|cancelled)$/m.test(events);
      const fail = (outcome: TestResult["outcome"]): void =>
        resolve({ ...empty, stopped, outcome });
      if (!stopped) return fail("unknown");
      if (reason) return fail(reason);
      const match = /^MC_READY\n([A-Za-z0-9+/=\n]*)\nMC_EXIT:(\d+)\n$/.exec(serial);
      if (!match || !events.includes("STOPPED guest")) return fail("invalid");
      const output = Buffer.from(match[1], "base64");
      if (output.length > limit) return fail("limit");
      resolve({ ...parseReport(target, output.toString(), Number(match[2])), stopped });
    });
  });
}

export async function runTest(
  root: string,
  scope: TestScope,
  signal: AbortSignal,
  onProgress?: (stage: "running" | "cleaning") => void,
  allowed?: () => boolean,
): Promise<ApprovalResponse> {
  if (active) return { success: false, error: "已有隔离任务" };
  active = true;
  const notify = (stage: "running" | "cleaning"): void => {
    try {
      onProgress?.(stage);
    } catch {
      /* 窗口可能已退出，仍须清理。 */
    }
  };
  const start = performance.now();
  let folder: string | undefined;
  let lease: ReturnType<typeof acquireTrial> | undefined;
  let launched = false,
    cleaned = false,
    stale = false;
  let result: Counts = { ...empty, outcome: "unavailable" };
  try {
    const data = snapshot(root, scope.path);
    if (data.scope.digest !== scope.digest) throw new TestIssue(outdated);
    if (hasLease()) throw new TestIssue(recoveryMessage);
    if (allowed) {
      if (!allowed()) throw new TestIssue("本次授权已失效");
      lease = acquireTrial();
      folder = lease.folder;
    } else
      folder = await fs.promises.mkdtemp(path.join(fs.realpathSync(os.tmpdir()), "mindcode-test-"));
    // Pin the actual instance to checked private copies, independent of later runtime rebuilds.
    for (const name of Object.keys(pinned)) {
      const source = path.join(runtime, name);
      if (ordinary(source).size > 110 * limit) throw new TestIssue(unavailable);
      await fs.promises.copyFile(source, path.join(folder, name), fs.constants.COPYFILE_FICLONE);
    }
    await verifyAssets(folder);
    const ram = path.join(folder, "base");
    await fs.promises.appendFile(ram, overlay(data));
    if (snapshot(root, scope.path).scope.digest !== scope.digest) throw new TestIssue(outdated);
    if (signal.aborted) {
      cleaned = true;
      result = { ...empty, outcome: "cancelled" };
    } else {
      if (allowed && (!allowed() || !enrolled())) throw new TestIssue("本次授权已失效");
      launched = true;
      const vm = boot(ram, scope.path, signal, lease?.launched);
      notify("running");
      const { stopped, ...counts } = await vm;
      result = counts;
      cleaned = stopped;
      try {
        stale = snapshot(root, scope.path).scope.digest !== scope.digest;
      } catch {
        stale = true;
      }
    }
  } catch (e) {
    if (!launched) throw e;
    result = { ...empty, outcome: "unknown" };
  } finally {
    if (folder) {
      notify("cleaning");
      try {
        if (lease) {
          if (!launched || cleaned) lease.release();
        } else await fs.promises.rm(folder, { recursive: true, force: true });
      } catch {
        cleaned = false;
      }
    }
    active = false;
  }
  const testResult = {
    ...result,
    launched,
    cleaned,
    stale,
    elapsedMs: Math.round(performance.now() - start),
  };
  const success = cleaned && !stale && result.outcome === "passed";
  return {
    success,
    testResult,
    data: testResult,
    error: success ? undefined : stale ? "结果对应旧版本" : "隔离测试未通过",
  };
}
