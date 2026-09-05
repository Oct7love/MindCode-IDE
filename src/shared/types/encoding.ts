/** 支持的编码 id（与 core/encoding 的 SUPPORTED_ENCODINGS 一一对应，由 satisfies 约束） */
export const ENCODING_IDS = [
  "utf8",
  "utf8bom",
  "utf16le",
  "utf16be",
  "gbk",
  "gb18030",
  "big5",
  "shiftjis",
  "eucjp",
  "euckr",
  "iso88591",
  "iso88592",
  "iso88595",
  "iso885915",
  "windows1250",
  "windows1251",
  "windows1252",
  "windows1253",
  "windows1254",
  "windows1255",
  "windows1256",
  "koi8r",
  "koi8u",
] as const;

export type EncodingId = (typeof ENCODING_IDS)[number];
