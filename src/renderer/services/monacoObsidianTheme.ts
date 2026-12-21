/**
 * 默认主题（MindCode Obsidian）对应的 Monaco 主题数据。
 * 不导入 monaco-editor，方便测试直接读取；由 CodeEditor 注册为 "mindcode-dark"。
 * 底色必须等于 tokens.css 的 --mc-bg-editor（有守卫测试）。
 */
export interface MonacoThemeData {
  base: "vs-dark";
  inherit: true;
  rules: { token: string; foreground: string; fontStyle?: string }[];
  colors: Record<string, string>;
}

export const OBSIDIAN_MONACO_THEME: MonacoThemeData = {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "6A9955", fontStyle: "italic" },
    { token: "keyword", foreground: "C586C0" },
    { token: "string", foreground: "CE9178" },
    { token: "number", foreground: "B5CEA8" },
    { token: "regexp", foreground: "D16969" },
    { token: "type", foreground: "4EC9B0" },
    { token: "class", foreground: "4EC9B0" },
    { token: "function", foreground: "DCDCAA" },
    { token: "variable", foreground: "9CDCFE" },
    { token: "variable.predefined", foreground: "4FC1FF" },
    { token: "constant", foreground: "4FC1FF" },
    { token: "parameter", foreground: "9CDCFE" },
    { token: "property", foreground: "9CDCFE" },
    { token: "punctuation", foreground: "D4D4D4" },
    { token: "operator", foreground: "D4D4D4" },
    { token: "tag", foreground: "569CD6" },
    { token: "attribute.name", foreground: "9CDCFE" },
    { token: "attribute.value", foreground: "CE9178" },
  ],
  colors: {
    // 背景 - 更深邃
    "editor.background": "#13151A",
    "editor.foreground": "#E5E5E5",
    "editor.lineHighlightBackground": "#12121580",
    "editor.lineHighlightBorder": "#00000000",
    // 选择 - 紫蓝色调
    "editor.selectionBackground": "#3b82f640",
    "editor.selectionHighlightBackground": "#3b82f625",
    "editor.inactiveSelectionBackground": "#3b82f620",
    // 光标
    "editorCursor.foreground": "#8b5cf6",
    "editorCursor.background": "#13151A",
    // 空白和缩进
    "editorWhitespace.foreground": "#2a2a2d",
    "editorIndentGuide.background": "#1f1f23",
    "editorIndentGuide.activeBackground": "#3f3f46",
    // 行号
    "editorLineNumber.foreground": "#3f3f46",
    "editorLineNumber.activeForeground": "#a1a1aa",
    "editorGutter.background": "#13151A",
    // 查找
    "editor.findMatchBackground": "#8b5cf640",
    "editor.findMatchHighlightBackground": "#6366f130",
    // 括号匹配
    "editorBracketMatch.background": "#8b5cf620",
    "editorBracketMatch.border": "#8b5cf6",
    // 滚动条
    "editorOverviewRuler.border": "#0f0f12",
    // Widget
    "editorWidget.background": "#111114",
    "editorWidget.border": "#1f1f23",
    "editorSuggestWidget.background": "#111114",
    "editorSuggestWidget.border": "#1f1f23",
    "editorSuggestWidget.selectedBackground": "#3b82f630",
    "editorSuggestWidget.highlightForeground": "#8b5cf6",
    "editorHoverWidget.background": "#111114",
    "editorHoverWidget.border": "#1f1f23",
    // Peek View
    "peekView.border": "#8b5cf6",
    "peekViewEditor.background": "#0d0d10",
    "peekViewResult.background": "#111114",
    "peekViewTitle.background": "#111114",
    // 滚动条
    "scrollbar.shadow": "#00000000",
    "scrollbarSlider.background": "#ffffff12",
    "scrollbarSlider.hoverBackground": "#ffffff20",
    "scrollbarSlider.activeBackground": "#ffffff30",
    // Ghost Text / Inline Completion
    "editorGhostText.foreground": "#6366f180",
    "editorGhostText.background": "#00000000",
    "editorGhostText.border": "#00000000",
    // Minimap
    "minimap.background": "#13151A",
    "minimapSlider.background": "#ffffff10",
    "minimapSlider.hoverBackground": "#ffffff18",
    "minimapSlider.activeBackground": "#ffffff25",
  },
};
