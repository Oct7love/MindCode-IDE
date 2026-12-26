/**
 * 样式守卫测试的公共工具：读文件、取 :root 变量、算对比度、求从入口可达的源文件。
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ENTRY = "src/renderer/main.tsx";
const EXTENSIONS = [".tsx", ".ts", ".css", "/index.tsx", "/index.ts"];
/** 与 vite.config.ts 的 resolve.alias 保持一致（长的前缀在前） */
const ALIASES: [string, string][] = [
  ["@shared/", "src/shared/"],
  ["@components/", "src/renderer/components/"],
  ["@services/", "src/renderer/services/"],
  ["@hooks/", "src/renderer/hooks/"],
  ["@stores/", "src/renderer/stores/"],
  ["@core/", "src/core/"],
  ["@extensions/", "src/extensions/"],
  ["@renderer/", "src/renderer/"],
  ["@/", "src/"],
];
const IMPORT_RE =
  /(?:import|export)(?!\s+type\b)\s+(?:[^'"]*?from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|@import\s+["']([^"']+)["']/g;

export function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

export function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** 一个 CSS 块：选择器（或 at 规则的前导）与花括号内的原文 */
export interface CssBlock {
  selector: string;
  body: string;
  /** 位于 @media / @supports / @layer 之内，只在条件成立时生效 */
  conditional: boolean;
}

/** 顶层块；@media / @supports 会被展开成其内部的块，@keyframes 等保持原样 */
export function topLevelBlocks(css: string, conditional = false): CssBlock[] {
  const text = stripComments(css);
  const blocks: CssBlock[] = [];
  let depth = 0;
  let start = 0;
  let open = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      if (depth === 0) open = i;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        const selector = text.slice(start, open).replace(/\s+/g, " ").trim();
        const body = text.slice(open + 1, i);
        if (/^@(media|supports|layer)\b/.test(selector)) blocks.push(...topLevelBlocks(body, true));
        else blocks.push({ selector, body, conditional });
        start = i + 1;
      }
    } else if (ch === ";" && depth === 0) {
      start = i + 1; // @import 之类没有块的语句
    }
  }
  return blocks;
}

/** 块内直接声明的自定义属性 */
export function customProps(body: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:\s*([^;{}]+)/g)) {
    vars[m[1]] = m[2].replace(/\s+/g, " ").trim();
  }
  return vars;
}

/** 无条件的 :root 块里的自定义属性（媒体查询内的覆盖不算）；后写的覆盖先写的 */
export function rootVars(css: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const block of topLevelBlocks(css)) {
    if (block.selector === ":root" && !block.conditional)
      Object.assign(vars, customProps(block.body));
  }
  return vars;
}

function channel(value: number): number {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 对比度，入参为 #rrggbb */
export function contrast(fgHex: string, bgHex: string): number {
  const [hi, lo] = [luminance(fgHex), luminance(bgHex)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

/** 半透明的一层（rgba 或 color-mix 到 transparent）盖在 #rrggbb 上之后的颜色 */
export function over(layer: string, bgHex: string): string {
  const rgba = layer.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  const mixed = layer.match(/^color-mix\(in srgb, #([0-9a-f]{6}) (\d+)%, transparent\)$/i);
  if (!rgba && !mixed) throw new Error(`认不出的半透明底色：${layer}`);
  const top = rgba
    ? rgba.slice(1, 4).map(Number)
    : [0, 2, 4].map((i) => parseInt(mixed![1].slice(i, i + 2), 16));
  const alpha = rgba ? Number(rgba[4]) : Number(mixed![2]) / 100;
  const channels = top.map((v, i) => {
    const under = parseInt(bgHex.slice(1 + i * 2, 3 + i * 2), 16);
    return Math.round(v * alpha + under * (1 - alpha));
  });
  return `#${channels.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function resolveImport(fromFile: string, spec: string): string | null {
  // CSS URL 或纯锚点不是源码模块
  if (/^(https?:|data:)/.test(spec)) return null;
  let base: string;
  if (spec.startsWith(".")) {
    base = path.resolve(path.dirname(fromFile), spec);
  } else {
    const alias = ALIASES.find(([prefix]) => spec.startsWith(prefix));
    if (!alias) return null; // 第三方包（react、tailwindcss 等）
    base = path.join(ROOT, alias[1], spec.slice(alias[0].length));
  }
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const ext of EXTENSIONS) {
    if (fs.existsSync(base + ext)) return base + ext;
  }
  throw new Error(`无法解析本地或别名导入 "${spec}"（来自 ${path.relative(ROOT, fromFile)}）`);
}

let reachableCache: string[] | null = null;

/** 从 src/renderer/main.tsx 沿 import / import() / @import 可达的 src/ 下文件（相对仓库根） */
export function reachableFiles(): string[] {
  if (reachableCache) return reachableCache;
  const seen = new Set<string>();
  const queue = [path.join(ROOT, ENTRY)];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(file, "utf8");
    for (const m of source.matchAll(IMPORT_RE)) {
      const target = resolveImport(file, m[1] || m[2] || m[3]);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  reachableCache = [...seen].map((f) => path.relative(ROOT, f)).sort();
  return reachableCache;
}

/** 可达文件里的 CSS */
export function reachableCss(): string[] {
  return reachableFiles().filter((f) => f.endsWith(".css"));
}

/** 比较变量值时忽略大小写与空白 */
export function norm(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, "").toLowerCase();
}

/** Emoji、杂项符号、装饰符号、技术符号、几何图形、箭头补充、∞，以及只会被当作图标用的四个回转箭头（↩ ↪ ↺ ↻） */
const GLYPH_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2B00}-\u{2BFF}\u{221E}\u{21A9}\u{21AA}\u{21BA}\u{21BB}]/gu;
/** 键帽符号是规格要求的写法，不算图标字形 */
const KEYCAPS = new Set(["⌘", "⌥", "⌃", "⌫", "⏎"]);

/** 文本里充当图标的 Emoji / 符号字形 */
export function iconGlyphs(text: string): string[] {
  return (text.match(GLYPH_RE) ?? []).filter((ch) => !KEYCAPS.has(ch));
}
