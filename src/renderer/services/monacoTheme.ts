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

/** 给 #rrggbb 加上透明度；不是六位十六进制时返回 null */
export function withAlpha(hex: string | null, alpha: number): string | null {
  return hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex + byteHex(alpha * 255) : null;
}

/** 浮层配色用到的几种颜色（都已是 Monaco 能用的十六进制；取不到的为 null） */
export interface OverlayPalette {
  overlay: string | null;
  input: string | null;
  border: string | null;
  borderSubtle: string | null;
  focus: string | null;
  text: string | null;
  textSecondary: string | null;
  textMuted: string | null;
  accent: string | null;
  hover: string | null;
  active: string | null;
  danger: string | null;
  warning: string | null;
  /** 浮层投影 */
  shadow: string;
}

/**
 * 补全、悬停、查找、右键菜单、快速输入、窥视等浮层，以及波浪线的配色。
 * 默认主题与其他主题都从这里取同一组键，所以换主题时不会有哪个浮层退回 Monaco 自带的颜色。
 */
export function overlayColors(p: OverlayPalette): Record<string, string> {
  const entries: [string, string | null][] = [
    ["foreground", p.text],
    ["descriptionForeground", p.textSecondary],
    ["icon.foreground", p.textSecondary],
    ["focusBorder", p.focus],
    ["widget.shadow", p.shadow],
    ["widget.border", p.border],
    ["toolbar.hoverBackground", p.hover],
    // 通用小部件：查找栏、重命名框等
    ["editorWidget.background", p.overlay],
    ["editorWidget.foreground", p.text],
    ["editorWidget.border", p.border],
    ["editorWidget.resizeBorder", p.focus],
    // 补全
    ["editorSuggestWidget.background", p.overlay],
    ["editorSuggestWidget.foreground", p.text],
    ["editorSuggestWidget.border", p.border],
    ["editorSuggestWidget.selectedBackground", p.active],
    ["editorSuggestWidget.selectedForeground", p.text],
    ["editorSuggestWidget.highlightForeground", p.accent],
    ["editorSuggestWidget.focusHighlightForeground", p.accent],
    ["editorSuggestWidgetStatus.foreground", p.textMuted],
    // 悬停
    ["editorHoverWidget.background", p.overlay],
    ["editorHoverWidget.foreground", p.text],
    ["editorHoverWidget.border", p.border],
    ["editorHoverWidget.statusBarBackground", p.input],
    // 输入框与里面的开关
    ["input.background", p.input],
    ["input.foreground", p.text],
    ["input.border", p.border],
    ["input.placeholderForeground", p.textMuted],
    ["inputOption.activeBackground", p.active],
    ["inputOption.activeForeground", p.text],
    ["inputOption.activeBorder", "#00000000"],
    ["inputOption.hoverBackground", p.hover],
    // 列表（补全、快速输入、窥视结果都用它）
    ["list.hoverBackground", p.hover],
    ["list.hoverForeground", p.text],
    ["list.activeSelectionBackground", p.active],
    ["list.activeSelectionForeground", p.text],
    ["list.inactiveSelectionBackground", p.active],
    ["list.focusBackground", p.active],
    ["list.focusForeground", p.text],
    ["list.highlightForeground", p.accent],
    ["list.focusHighlightForeground", p.accent],
    // 右键菜单
    ["menu.background", p.overlay],
    ["menu.foreground", p.text],
    ["menu.selectionBackground", p.active],
    ["menu.selectionForeground", p.text],
    ["menu.separatorBackground", p.borderSubtle],
    ["menu.border", p.border],
    // 快速输入（F1）
    ["quickInput.background", p.overlay],
    ["quickInput.foreground", p.text],
    ["quickInputTitle.background", p.overlay],
    ["quickInputList.focusBackground", p.active],
    ["quickInputList.focusForeground", p.text],
    ["pickerGroup.foreground", p.textMuted],
    ["pickerGroup.border", p.borderSubtle],
    ["keybindingLabel.background", p.hover],
    ["keybindingLabel.foreground", p.textSecondary],
    ["keybindingLabel.border", p.border],
    ["keybindingLabel.bottomBorder", p.border],
    // 窥视
    ["peekView.border", p.focus],
    ["peekViewEditor.background", p.input],
    ["peekViewResult.background", p.overlay],
    ["peekViewResult.selectionBackground", p.active],
    ["peekViewTitle.background", p.overlay],
    ["peekViewTitleLabel.foreground", p.text],
    ["peekViewTitleDescription.foreground", p.textMuted],
    // 其他
    ["editorCodeLens.foreground", p.textMuted],
    ["editorLink.activeForeground", p.accent],
    ["textLink.foreground", p.accent],
    ["textLink.activeForeground", p.accent],
    ["textCodeBlock.background", p.input],
    // 波浪线
    ["editorError.foreground", p.danger],
    ["editorWarning.foreground", p.warning],
    ["editorInfo.foreground", p.accent],
    ["editorHint.foreground", p.textMuted],
  ];
  const colors: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (value) colors[key] = value;
  }
  return colors;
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

  // 取到的可能是没解析的 color-mix(...)：当前项与选区的底色转不了时，从强调色自己算
  const accent = hex("--mc-accent");
  const active = hex("--mc-bg-active") ?? withAlpha(accent, 0.13);
  const selection = hex("--mc-bg-selection") ?? withAlpha(accent, 0.22);
  const ink = light ? "#000000" : "#ffffff";

  const entries: [string, string | null][] = [
    ["editor.background", background],
    ["editorGutter.background", background],
    ["minimap.background", background],
    ["editor.foreground", hex("--mc-text-primary")],
    ["editor.lineHighlightBackground", withAlpha(ink, 0.03)],
    ["editor.lineHighlightBorder", "#00000000"],
    ["editor.selectionBackground", selection],
    ["editor.inactiveSelectionBackground", active],
    ["editorLineNumber.foreground", hex("--mc-editor-line-number")],
    ["editorLineNumber.activeForeground", hex("--mc-text-secondary")],
    ["editorCursor.foreground", accent],
    ["editorBracketMatch.background", active],
    ["editorBracketMatch.border", hex("--mc-border-focus")],
    ["diffEditor.insertedTextBackground", hex("--mc-success-bg")],
    ["diffEditor.insertedLineBackground", hex("--mc-success-bg")],
    ["diffEditor.removedTextBackground", hex("--mc-danger-bg")],
    ["diffEditor.removedLineBackground", hex("--mc-danger-bg")],
    ["scrollbar.shadow", "#00000000"],
    ["scrollbarSlider.background", withAlpha(ink, 0.1)],
    ["scrollbarSlider.hoverBackground", withAlpha(ink, 0.18)],
    ["scrollbarSlider.activeBackground", withAlpha(ink, 0.24)],
  ];

  const colors: Record<string, string> = overlayColors({
    overlay: hex("--mc-bg-overlay"),
    input: hex("--mc-bg-input"),
    border: hex("--mc-border-default"),
    borderSubtle: hex("--mc-border-subtle"),
    focus: hex("--mc-border-focus"),
    text: hex("--mc-text-primary"),
    textSecondary: hex("--mc-text-secondary"),
    textMuted: hex("--mc-text-muted"),
    accent,
    hover: hex("--mc-bg-hover") ?? withAlpha(ink, 0.045),
    active,
    danger: hex("--mc-danger"),
    warning: hex("--mc-warning"),
    shadow: light ? "#00000029" : "#00000080",
  });
  for (const [key, value] of entries) {
    if (value) colors[key] = value;
  }
  return { base: light ? "vs" : "vs-dark", inherit: true, rules: [], colors };
}
