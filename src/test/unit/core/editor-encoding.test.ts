import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readFileWithEncoding,
  writeFileWithEncoding,
  SUPPORTED_ENCODINGS,
} from "../../../core/encoding";
import { IndexService } from "../../../core/indexing/indexService";

const root = mkdtempSync(join(tmpdir(), "mindcode-encoding-"));
const path = join(root, "fixture.txt");
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("文件编码", () => {
  it.each(SUPPORTED_ENCODINGS)("按 $label 保存后可无损重开", ({ id }) => {
    writeFileWithEncoding(path, "abc\r\n", id);
    expect(readFileWithEncoding(path, id)).toEqual({
      encoding: id,
      content: "abc\r\n",
      lossless: true,
    });
  });
  it.each([
    ["shiftjis", "const name = 'こんにちは世界';\r\n"],
    ["shiftjis", "日本語"],
    ["shiftjis", "テスト用のファイルです"],
    ["gbk", "简体中文，测试保存"],
    ["gb18030", "中文😀"],
  ] as const)("自动识别 %s 并保留原始字节：%s", (encoding, content) => {
    writeFileWithEncoding(path, content, encoding);
    const before = readFileSync(path);
    const file = readFileWithEncoding(path);
    expect(file).toEqual({ encoding, content, lossless: true });
    writeFileWithEncoding(path, file.content, file.encoding);
    expect(readFileSync(path)).toEqual(before);
  });

  it("英文文件头超过 4096 字节仍识别 GBK，不能编码的字符不会改动原文件", () => {
    const prefix = "a".repeat(8192);
    const bytes = Buffer.concat([Buffer.from(prefix), Buffer.from([0xd6, 0xd0, 0xce, 0xc4])]);
    writeFileSync(path, bytes);
    expect(readFileWithEncoding(path)).toMatchObject({
      encoding: "gbk",
      content: prefix + "中文",
      lossless: true,
    });
    expect(() => writeFileWithEncoding(path, "中文😀", "gbk")).toThrow(/UTF-8/);
    expect(readFileSync(path)).toEqual(bytes);
    writeFileWithEncoding(path, "中文😀", "gb18030");
    expect(readFileWithEncoding(path)).toMatchObject({ encoding: "gb18030", content: "中文😀" });
  });
  it("无 BOM 的 UTF-16 不丢首字，错误解码标为不可回写", () => {
    writeFileSync(path, Buffer.from("你好", "utf16le"));
    expect(readFileWithEncoding(path, "utf16le")).toEqual({
      encoding: "utf16leRaw",
      content: "你好",
      lossless: true,
    });
    writeFileSync(path, Buffer.from([0x81]));
    expect(readFileWithEncoding(path).lossless).toBe(false);
  });
});

it("使用真实 sql.js 初始化并索引 TSX，能查到符号，清空后不再命中", async () => {
  const service = new IndexService();
  try {
    writeFileSync(join(root, "View.tsx"), "export function View() { return <main />; }");
    await service.initialize();
    await service.indexDirectory(root);
    expect(service.getProgress()).toMatchObject({ status: "complete", indexedFiles: 1 });
    expect((await service.searchSymbols("View")).length).toBeGreaterThan(0);
    service.clearIndex();
    expect(await service.searchSymbols("View")).toEqual([]);
  } finally {
    service.close();
  }
});
