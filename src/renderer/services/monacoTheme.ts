/**
 * 非默认主题的编辑器配色：从当前生效的 --mc-* 变量生成 Monaco 主题数据。
 * 不导入 monaco-editor；由 CodeEditor 负责注册与切换（默认主题见 monacoObsidianTheme.ts）。
 *
 * Monaco 只接受 #rrggbb / #rrggbbaa，其他写法会被渲染成红色，所以这里统一转换，转不了的项省略。
 */

export interface DerivedMonacoTheme {
  base: "vs" | "vs-dark";
  inherit: true;
  rules: never[];
  colors: Record<string, string>;
}

export const DEFAULT_THEME_ID = "mindcode-dark";

/** 默认主题对应固定的 Monaco 主题名，其他主题各有一个带前缀的名字 */
export function monacoThemeName(themeId: string): string {
  return themeId === DEFAULT_THEME_ID ? DEFAULT_THEME_ID : `mindcode-${themeId}`;
}

function byteHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");
}

/** 把 CSS 颜色写法转成 Monaco 能用的十六进制；认不出时返回 null */
export function toMonacoHex(color: string): string | null {
  const value = color.trim();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value)) return value;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(
    value,
  );
  if (!rgb) return null;
  const [r, g, b] = [rgb[1], rgb[2], rgb[3]].map(Number);
  const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]);
  const base = `#${byteHex(r)}${byteHex(g)}${byteHex(b)}`;
  return alpha >= 1 ? base : base + byteHex(alpha * 255);
}

function isLight(hex: string): boolean {
  const channel = (i: number): number => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5) > 0.5;
}

/** read(name) 返回某个 CSS 变量当前的值（例如取自 getComputedStyle） */
export function buildMonacoTheme(read: (name: string) => string): DerivedMonacoTheme {
  const hex = (name: string): string | null => toMonacoHex(read(name));
  const background = hex("--mc-bg-editor") ?? "#1e1e1e";
  const light = isLight(background);

  const entries: [string, string | null][] = [
    ["editor.background", background],
    ["editorGutter.background", background],
    ["minimap.background", background],
    ["editor.foreground", hex("--mc-text-primary")],
    ["editor.lineHighlightBackground", light ? "#00000008" : "#ffffff08"],
    ["editor.lineHighlightBorder", "#00000000"],
    ["editorLineNumber.foreground", hex("--mc-editor-line-number")],
    ["editorLineNumber.activeForeground", hex("--mc-text-secondary")],
    ["editorCursor.foreground", hex("--mc-accent")],
    ["editorWidget.background", hex("--mc-bg-overlay")],
    ["editorWidget.border", hex("--mc-border-default")],
    ["editorSuggestWidget.background", hex("--mc-bg-overlay")],
    ["editorSuggestWidget.border", hex("--mc-border-default")],
    ["editorHoverWidget.background", hex("--mc-bg-overlay")],
    ["editorHoverWidget.border", hex("--mc-border-default")],
  ];

  const colors: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (value) colors[key] = value;
  }
  return { base: light ? "vs" : "vs-dark", inherit: true, rules: [], colors };
}
