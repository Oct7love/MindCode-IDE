import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

// Only explicitly enrolled development installations have this private directory.
// A checkout, a copied output tree and the packaged application are not enrolled.
const base = path.resolve(__dirname, "../../../../out/local-isolation-trial");
const active = path.join(base, "active");
const owner = path.join(active, "owner");
const guest = path.join(active, "guest");
export const recoveryMessage = "上次隔离测试的清理尚未确认。请在设置的 AI 权限中重新检查。";
function localDirectory(p: string): fs.Stats {
  const st = fs.lstatSync(p);
  if (
    !st.isDirectory() ||
    st.uid !== process.getuid?.() ||
    st.mode & 0o077 ||
    fs.realpathSync(p) !== p
  )
    throw Error(recoveryMessage);
  return st;
}
export function enrolled(): boolean {
  if (process.platform !== "darwin" || process.arch !== "arm64") return false;
  try {
    const { dev, ino } = localDirectory(base);
    const marker = path.join(base, "allowed");
    return (
      fs.lstatSync(marker).isFile() &&
      fs.readFileSync(marker, "utf8") === JSON.stringify([base, dev, ino])
    );
  } catch {
    return false;
  }
}
export function hasLease(): boolean {
  try {
    fs.lstatSync(active);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ENOENT";
  }
}
function stillRunning(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 1) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
// Never signal a recovered PID. The helper monitors its parent and stops on loss.
function release(expected?: string): void {
  const { dev, ino } = localDirectory(active);
  const files = fs.readdirSync(active);
  for (const file of files) {
    const st = fs.lstatSync(path.join(active, file));
    if (
      !["owner", "guest", "Image", "helper", "base"].includes(file) ||
      !st.isFile() ||
      st.nlink !== 1 ||
      st.uid !== process.getuid?.()
    )
      throw Error(recoveryMessage);
  }
  const raw = fs.readFileSync(owner, "utf8");
  const info = JSON.parse(raw);
  if (
    info.dev !== dev ||
    info.ino !== ino ||
    !info.nonce ||
    (expected ? info.nonce !== expected : info.pid !== process.pid && stillRunning(info.pid))
  )
    throw Error(recoveryMessage);
  if (files.includes("guest") && stillRunning(Number(fs.readFileSync(guest, "utf8"))))
    throw Error(recoveryMessage);
  // Delete only known files, removing the ownership record last.
  for (const file of files) if (file !== "owner") fs.unlinkSync(path.join(active, file));
  fs.unlinkSync(owner);
  fs.rmdirSync(active);
}
export function recoverTrial(): void {
  if (!enrolled()) throw Error(recoveryMessage);
  if (hasLease()) release();
}
export function acquireTrial(): { folder: string; launched(pid: number): void; release(): void } {
  if (!enrolled()) throw Error(recoveryMessage);
  fs.mkdirSync(active, { mode: 0o700 });
  const { dev, ino } = localDirectory(active);
  const nonce = randomUUID();
  fs.writeFileSync(owner, JSON.stringify({ pid: process.pid, dev, ino, nonce }), {
    flag: "wx",
    mode: 0o600,
  });
  return {
    folder: active,
    launched(pid: number) {
      fs.writeFileSync(guest, String(pid), { flag: "wx", mode: 0o600 });
    },
    release() {
      release(nonce);
    },
  };
}
