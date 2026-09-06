/**
 * 契约一致性（静态扫描，不加载任何 handler 模块，避免 electron/sql.js 等副作用）：
 * 1. src/main 下除 _typed.ts 外不允许出现裸 ipcMain.handle/on 与 webContents/sender.send。
 * 2. typedHandle 注册的通道集合 == INVOKE_CHANNELS；typedOn == SEND_CHANNELS；sendToRenderer == EVENT_CHANNELS。
 * 任何一端多一个或少一个通道都会失败，防止契约再次漂移。
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { INVOKE_CHANNELS, SEND_CHANNELS, EVENT_CHANNELS } from "@shared/types/ipc";

// 注意：不能写 new URL("../../../main/", import.meta.url) —— Vite 会在转换期把
// “字面量 + import.meta.url”的 new URL 重写成 dev server 资源地址
// （实测得到 http://localhost:3000/src/main/index.ts），fileURLToPath 随即报
// “The URL must be of scheme file”。直接把 import.meta.url 交给 fileURLToPath 不触发该重写。
const MAIN_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "main");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".ts") && !p.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

function collect(pattern: RegExp, sources: Array<{ file: string; text: string }>): Set<string> {
  const found = new Set<string>();
  for (const { text } of sources) {
    for (const m of text.matchAll(pattern)) found.add(m[1]);
  }
  return found;
}

const sources = walk(MAIN_DIR)
  .filter((f) => !f.endsWith("preload.ts"))
  .map((file) => ({ file, text: readFileSync(file, "utf8") }));
const nonWrapper = sources.filter((s) => !s.file.endsWith(join("ipc", "_typed.ts")));

describe("IPC 契约一致性（main）", () => {
  it("src/main 中除 _typed.ts 外没有裸 ipcMain.handle/on", () => {
    // 防止扫描空转：若 walk 没扫到文件，下面的 offenders 会假阳性通过。
    expect(nonWrapper.length).toBeGreaterThan(0);
    const offenders = nonWrapper
      .filter((s) => /ipcMain\.(handle|on)\(/.test(s.text))
      .map((s) => s.file);
    expect(offenders).toEqual([]);
  });

  it("src/main 中除 _typed.ts 外没有裸 webContents.send / sender.send", () => {
    const offenders = nonWrapper
      .filter((s) => /(webContents|sender)\??\.send\(/.test(s.text))
      .map((s) => s.file);
    expect(offenders).toEqual([]);
  });

  it("typedHandle 注册集合 == INVOKE_CHANNELS", () => {
    const found = collect(/typedHandle(?:<[^>]*>)?\(\s*"([^"]+)"/g, nonWrapper);
    expect([...found].sort()).toEqual([...INVOKE_CHANNELS].sort());
  });

  it("typedOn 注册集合 == SEND_CHANNELS", () => {
    const found = collect(/typedOn(?:<[^>]*>)?\(\s*"([^"]+)"/g, nonWrapper);
    expect([...found].sort()).toEqual([...SEND_CHANNELS].sort());
  });

  it("sendToRenderer 推送集合 == EVENT_CHANNELS", () => {
    const found = collect(/sendToRenderer\(\s*[^,]+?,\s*"([^"]+)"/g, nonWrapper);
    expect([...found].sort()).toEqual([...EVENT_CHANNELS].sort());
  });

  it("main 侧未使用任何契约之外的字符串通道（模板字符串也不允许）", () => {
    const offenders = nonWrapper
      .filter(
        (s) =>
          /sendToRenderer\(\s*[^,]+?,\s*`/.test(s.text) ||
          /typed(Handle|On)(?:<[^>]*>)?\(\s*`/.test(s.text),
      )
      .map((s) => s.file);
    expect(offenders).toEqual([]);
  });
});
