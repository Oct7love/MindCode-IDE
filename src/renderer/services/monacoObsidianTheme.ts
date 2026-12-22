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
    // 画布：与 --mc-bg-editor 一致（有测试核对）
    "editor.background": "#13151A",
    "editorGutter.background": "#13151A",
    "minimap.background": "#13151A",
    "editor.foreground": "#D4D8E4",
    "editor.lineHighlightBackground": "#FFFFFF06",
    "editor.lineHighlightBorder": "#00000000",
    // 选区与查找：强调色加透明度
    "editor.selectionBackground": "#7C86FF38",
    "editor.selectionHighlightBackground": "#7C86FF1F",
    "editor.inactiveSelectionBackground": "#7C86FF1F",
    "editor.findMatchBackground": "#7C86FF52",
    "editor.findMatchHighlightBackground": "#7C86FF29",
    // 光标
    "editorCursor.foreground": "#7C86FF",
    "editorCursor.background": "#13151A",
    // 空白与缩进线
    "editorWhitespace.foreground": "#FFFFFF14",
    "editorIndentGuide.background1": "#FFFFFF0D",
    "editorIndentGuide.activeBackground1": "#FFFFFF24",
    // 行号：规格 E.3
    "editorLineNumber.foreground": "#4B5263",
    "editorLineNumber.activeForeground": "#9BA1B0",
    // 括号匹配
    "editorBracketMatch.background": "#7C86FF24",
    "editorBracketMatch.border": "#7C86FF7A",
    "editorOverviewRuler.border": "#00000000",
    // 浮层：与 --mc-bg-overlay 一致
    "editorWidget.background": "#1D2029",
    "editorWidget.border": "#FFFFFF17",
    "editorSuggestWidget.background": "#1D2029",
    "editorSuggestWidget.border": "#FFFFFF17",
    "editorSuggestWidget.selectedBackground": "#7C86FF2E",
    "editorSuggestWidget.highlightForeground": "#7C86FF",
    "editorHoverWidget.background": "#1D2029",
    "editorHoverWidget.border": "#FFFFFF17",
    // 窥视
    "peekView.border": "#7C86FF7A",
    "peekViewEditor.background": "#0F1115",
    "peekViewResult.background": "#1D2029",
    "peekViewTitle.background": "#1D2029",
    // Diff
    "diffEditor.insertedTextBackground": "#3FB95026",
    "diffEditor.removedTextBackground": "#F8514926",
    "diffEditor.insertedLineBackground": "#3FB95014",
    "diffEditor.removedLineBackground": "#F8514914",
    // 滚动条
    "scrollbar.shadow": "#00000000",
    "scrollbarSlider.background": "#FFFFFF1A",
    "scrollbarSlider.hoverBackground": "#FFFFFF2E",
    "scrollbarSlider.activeBackground": "#FFFFFF3D",
    // 行内补全
    "editorGhostText.foreground": "#858D9F99",
    "editorGhostText.background": "#00000000",
    "editorGhostText.border": "#00000000",
    // Minimap 滑块
    "minimapSlider.background": "#FFFFFF10",
    "minimapSlider.hoverBackground": "#FFFFFF18",
    "minimapSlider.activeBackground": "#FFFFFF25",
  },
};
