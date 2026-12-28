// 文件编码服务 - 支持多种编码格式（类似 VSCode）

import iconv from "iconv-lite";
import { isUtf8 } from "node:buffer";
import fs from "fs";
import { SUPPORTED_ENCODINGS, type EncodingId } from "../../shared/types/encoding";
export { SUPPORTED_ENCODINGS, type EncodingId };

// 将内部 ID 转换为 iconv-lite 兼容的编码名
function toIconvEncoding(id: string): string {
  const map: Record<string, string> = {
    utf8: "utf-8",
    utf8bom: "utf-8",
    utf16le: "utf-16le",
    utf16be: "utf-16be",
    utf16leRaw: "utf-16le",
    utf16beRaw: "utf-16be",
    gbk: "gbk",
    gb18030: "gb18030",
    big5: "big5",
    shiftjis: "shift_jis",
    eucjp: "euc-jp",
    euckr: "euc-kr",
    iso88591: "iso-8859-1",
    iso88592: "iso-8859-2",
    iso88595: "iso-8859-5",
    iso885915: "iso-8859-15",
    windows1250: "windows-1250",
    windows1251: "windows-1251",
    windows1252: "windows-1252",
    windows1253: "windows-1253",
    windows1254: "windows-1254",
    windows1255: "windows-1255",
    windows1256: "windows-1256",
    koi8r: "koi8-r",
    koi8u: "koi8-u",
  };
  return map[id] || id;
}

// Shift JIS 一级汉字和 GBK 扩展字重叠。只有全部非 ASCII 字符都在
// 这一段、且有多个汉字时才偏向日文，单字等歧义场景保留手动重开选项。
function looksLikeJisKanji(buffer: Buffer): boolean {
  let count = 0;
  for (let i = 0; i < buffer.length; i++) {
    if (buffer[i] < 0x80) continue;
    if (i + 1 >= buffer.length) return false;
    const pair = buffer.readUInt16BE(i);
    if (pair < 0x889f || pair > 0x9872) return false;
    count++;
    i++;
  }
  return count >= 2;
}

// 检测文件编码（简单版 - BOM 检测 + 启发式）
export function detectEncoding(buffer: Buffer): EncodingId {
  // 检查 BOM
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) return "utf8bom";
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return "utf16le";
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return "utf16be";

  // 使用完整内容，避免长 ASCII 文件头掩盖后面的中文。
  if (isUtf8(buffer)) return "utf8";
  const gbk = roundTrips(buffer, "gbk");
  if (!gbk && roundTrips(buffer, "gb18030")) return "gb18030";
  // 只采信全角假名，GBK 中文很容易被误解为半角片假名。
  const japanese = decode(buffer, "shiftjis");
  if (
    (!gbk || /[ぁ-ゖァ-ヺー]{2}/u.test(japanese) || looksLikeJisKanji(buffer)) &&
    /[ぁ-ゖァ-ヺ一-龯]/u.test(japanese) &&
    encode(japanese, "shiftjis").equals(buffer)
  )
    return "shiftjis";
  // 无 BOM 的历史编码没有唯一答案；不能无损还原的文件留给用户手动重开。
  return "gbk";
}

const bom: Partial<Record<EncodingId, Buffer>> = {
  utf8bom: Buffer.from([0xef, 0xbb, 0xbf]),
  utf16le: Buffer.from([0xff, 0xfe]),
  utf16be: Buffer.from([0xfe, 0xff]),
};

function decode(buffer: Buffer, encoding: EncodingId): string {
  const prefix = bom[encoding];
  const body =
    prefix && buffer.subarray(0, prefix.length).equals(prefix)
      ? buffer.subarray(prefix.length)
      : buffer;
  return iconv.decode(body, toIconvEncoding(encoding), { stripBOM: false });
}

function encode(content: string, encoding: EncodingId): Buffer {
  const data = iconv.encode(content, toIconvEncoding(encoding));
  const prefix = bom[encoding];
  return prefix ? Buffer.concat([prefix, data]) : data;
}

function roundTrips(buffer: Buffer, encoding: EncodingId): boolean {
  return encode(decode(buffer, encoding), encoding).equals(buffer);
}

export function readFileWithEncoding(
  filePath: string,
  encoding?: EncodingId,
): { content: string; encoding: EncodingId; lossless: boolean } {
  const buffer = fs.readFileSync(filePath);
  let detected = encoding ?? detectEncoding(buffer);
  // 手动指定 UTF-16 时，不能跳过无 BOM 文件的第一个字符。
  if (detected === "utf16le" && !buffer.subarray(0, 2).equals(bom.utf16le!))
    detected = "utf16leRaw";
  if (detected === "utf16be" && !buffer.subarray(0, 2).equals(bom.utf16be!))
    detected = "utf16beRaw";
  if (detected === "utf8" && buffer.subarray(0, 3).equals(bom.utf8bom!)) detected = "utf8bom";
  if (detected === "utf8bom" && !buffer.subarray(0, 3).equals(bom.utf8bom!)) detected = "utf8";
  const content = decode(buffer, detected);
  return { content, encoding: detected, lossless: encode(content, detected).equals(buffer) };
}

export function writeFileWithEncoding(
  filePath: string,
  content: string,
  encoding: EncodingId = "utf8",
): void {
  const buffer = encode(content, encoding);
  if (decode(buffer, encoding) !== content) {
    throw new Error(getEncodingLabel(encoding) + " 无法表示部分字符，请改用 UTF-8 或其他编码。");
  }
  fs.writeFileSync(filePath, buffer);
}

// 转换编码
export function convertEncoding(
  content: string,
  fromEncoding: EncodingId,
  toEncoding: EncodingId,
): string {
  if (fromEncoding === toEncoding) return content;
  const buffer = iconv.encode(content, toIconvEncoding(fromEncoding));
  return iconv.decode(buffer, toIconvEncoding(toEncoding));
}

// 获取编码标签
export function getEncodingLabel(id: EncodingId): string {
  const enc = SUPPORTED_ENCODINGS.find((e) => e.id === id);
  return enc?.label || id.toUpperCase();
}
