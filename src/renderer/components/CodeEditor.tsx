/**
 * MindCode - Monaco 代码编辑器组件
 * 基于 Monaco Editor 的专业代码编辑器
 */

import React, {
  useRef,
  useEffect,
  useCallback,
  useState,
  forwardRef,
  useImperativeHandle,
} from "react";
import * as monaco from "monaco-editor";
import { InlineEditWidget } from "./InlineEditWidget";
import type { CompletionRequest } from "../services/completionService";
import { completionService } from "../services/completionService";
import {
  triggerInlineCompletion,
  acceptCompletionWord,
  acceptCompletionLine,
} from "../services/inlineCompletionProvider";
import { registerStreamingCompletionProvider } from "../services/streamingCompletionProvider";
import { useAskTarget } from "../stores/useProviderStore";
import { isInlineCompletionAvailable } from "../../shared/models/catalog";
import { useLSP } from "../hooks/useLSP";
import { createNamedLogger } from "../utils/logger";

const log = createNamedLogger("CodeEditor");

// 配置 Monaco Worker - 使用 Vite 兼容的静态导入方式
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import cssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker";
import htmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";
import { OBSIDIAN_MONACO_THEME } from "../services/monacoObsidianTheme";
import { DEFAULT_THEME_ID, buildMonacoTheme, monacoThemeName } from "../services/monacoTheme";
import { toProblems, useMarkerStore } from "../stores/useMarkerStore";

self.MonacoEnvironment = {
  getWorker: function (_moduleId: string, label: string) {
    switch (label) {
      case "json":
        return new jsonWorker();
      case "css":
      case "scss":
      case "less":
        return new cssWorker();
      case "html":
      case "handlebars":
      case "razor":
        return new htmlWorker();
      case "typescript":
      case "javascript":
        return new tsWorker();
      default:
        return new editorWorker();
    }
  },
};

// 默认主题（Obsidian）的编辑器配色
monaco.editor.defineTheme("mindcode-dark", OBSIDIAN_MONACO_THEME);

const tsDefaults = monaco.languages.typescript.typescriptDefaults;
// 只查语法。编辑器读不到 node_modules、tsconfig 和没打开的文件，类型检查会把正常的 import 全部标红。
tsDefaults.setDiagnosticsOptions({
  ...tsDefaults.getDiagnosticsOptions(),
  noSemanticValidation: true,
});
// 允许 TSX 中的 JSX。
tsDefaults.setCompilerOptions({
  ...tsDefaults.getCompilerOptions(),
  jsx: monaco.languages.typescript.JsxEmit.Preserve,
});

// TypeScript worker 按 URI 后缀选择 TS/TSX 解析器。首个标签和后续标签使用相同规则。
function createFileModel(file: {
  path: string;
  content: string;
  language?: string;
}): monaco.editor.ITextModel {
  return monaco.editor.createModel(
    file.content,
    file.language || getLanguageFromPath(file.path),
    monaco.Uri.file(file.path),
  );
}

// 获取语言 ID
const getLanguageFromPath = (path: string): string => {
  const ext = path.split(".").pop()?.toLowerCase() || "";
  const languageMap: Record<string, string> = {
    ts: "typescript",
    tsx: "typescript",
    js: "javascript",
    jsx: "javascript",
    json: "json",
    html: "html",
    htm: "html",
    css: "css",
    scss: "scss",
    less: "less",
    md: "markdown",
    py: "python",
    go: "go",
    rs: "rust",
    java: "java",
    c: "c",
    cpp: "cpp",
    h: "c",
    hpp: "cpp",
    cs: "csharp",
    rb: "ruby",
    php: "php",
    sql: "sql",
    sh: "shell",
    bash: "shell",
    zsh: "shell",
    yml: "yaml",
    yaml: "yaml",
    xml: "xml",
    svg: "xml",
    vue: "vue",
    swift: "swift",
    kt: "kotlin",
    scala: "scala",
    dart: "dart",
    lua: "lua",
    r: "r",
    perl: "perl",
    dockerfile: "dockerfile",
  };
  return languageMap[ext] || "plaintext";
};

/** 编辑器窄于这个宽度就不显示小地图，把地方让给代码 */
const MINIMAP_MIN_WIDTH = 560;

interface EditorFile {
  path: string;
  content: string;
  language?: string;
}

interface CodeEditorProps {
  file?: EditorFile;
  onContentChange?: (content: string) => void;
  onSave?: (content: string) => void;
  onCursorPositionChange?: (line: number, column: number) => void; // 光标位置变化
  readOnly?: boolean;
  minimap?: boolean;
  lineNumbers?: "on" | "off" | "relative";
  wordWrap?: "on" | "off" | "wordWrapColumn" | "bounded";
  fontSize?: number;
  tabSize?: number;
  insertSpaces?: boolean;
  enableGhostText?: boolean; // 启用 Ghost Text 补全
  completionModel?: string; // 补全使用的模型
  workspacePath?: string | null; // 工作区路径(LSP需要)
  /** 当前打开的全部文件路径。给了之后，不在其中的模型会被释放——关掉标签就清掉它的内容和诊断 */
  openPaths?: string[];
  /** 要求定位到某个位置（例如点击“问题”里的条目）；行列从 1 开始，每次请求的 nonce 不同 */
  reveal?: { path: string; line: number; column: number; nonce: number } | null;
  onLSPStatusChange?: (status: { connected: boolean; language: string | null }) => void; // LSP状态回调
}

// AI 代码补全提供者
let inlineCompletionDisposable: monaco.IDisposable | null = null;
let currentFilePath = ""; // 当前文件路径

// 注释模式检测
const COMMENT_PATTERNS = ["//", "/*", "#", '"""', "'''", "<!--"];

/**
 * 判断是否应该使用 block 模式（复杂代码生成）
 */
const shouldUseBlockMode = (content: string, lineNumber: number): boolean => {
  const lines = content.split("\n");
  if (lineNumber < 1 || lineNumber > lines.length) return false;

  const currentLine = lines[lineNumber - 1] || "";
  const trimmed = currentLine.trimStart();

  // 注释行使用 block 模式
  if (COMMENT_PATTERNS.some((p) => trimmed.startsWith(p))) {
    return true;
  }

  // 空行且上一行是注释，使用 block 模式
  if (trimmed === "" && lineNumber > 1) {
    const prevLine = lines[lineNumber - 2].trimStart();
    if (COMMENT_PATTERNS.some((p) => prevLine.startsWith(p))) {
      return true;
    }
  }

  // 函数/类定义后的空行
  if (trimmed === "" && lineNumber > 1) {
    const prevLine = lines[lineNumber - 2].trimEnd();
    if (prevLine.endsWith("{") || prevLine.endsWith(":") || prevLine.endsWith(")")) {
      return true;
    }
  }

  return false;
};

/**
 * 创建基于本地补全服务的内联补全提供者 v2.0
 * - 智能 block/inline 模式切换
 * - 多行补全支持
 */
const _createLocalCompletionProvider = (): monaco.languages.InlineCompletionsProvider => ({
  provideInlineCompletions: async (monacoModel, position, _context, token) => {
    const fullContent = monacoModel.getValue();

    // 如果文件内容太少，不触发
    if (fullContent.trim().length < 5) {
      return { items: [] };
    }

    // 智能模式选择
    const mode = shouldUseBlockMode(fullContent, position.lineNumber) ? "block" : "inline";

    const request: CompletionRequest = {
      file_path: currentFilePath || monacoModel.uri.path,
      content: fullContent,
      cursor_line: position.lineNumber - 1,
      cursor_column: position.column - 1,
      mode,
    };

    try {
      if (token.isCancellationRequested) return { items: [] }; // 提前检查取消
      const response = await completionService.getCompletion(request);
      if (token.isCancellationRequested || !response || !response.completion) return { items: [] };

      // 多行补全：计算结束位置
      const completionLines = response.completion.split("\n");
      const endLineNumber = position.lineNumber + completionLines.length - 1;
      const lastLineLength = completionLines[completionLines.length - 1].length;
      const endColumn =
        completionLines.length === 1 ? position.column + lastLineLength : lastLineLength + 1;

      return {
        items: [
          {
            insertText: response.completion,
            range: new monaco.Range(position.lineNumber, position.column, endLineNumber, endColumn),
          },
        ],
        enableForwardStability: true, // 启用部分接受
      };
    } catch (e: unknown) {
      const err = e instanceof Error ? e : null;
      if (err?.name === "AbortError" || err?.message.includes("Canceled")) return { items: [] }; // 静默处理取消
      log.error("补全请求失败:", e);
      return { items: [] };
    }
  },
  freeInlineCompletions: () => {
    completionService.cancel();
  },
});

/** 暴露给父组件的编辑器句柄，供菜单/命令面板保存读取当前真实文本。 */
export type CodeEditorHandle = { getValue: () => string; setValue: (v: string) => void };

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor(
  {
    file,
    onContentChange,
    onSave,
    onCursorPositionChange,
    readOnly = false,
    minimap = true,
    lineNumbers = "on",
    wordWrap = "off",
    fontSize = 14,
    tabSize = 2,
    insertSpaces = true,
    enableGhostText = true,
    completionModel: _completionModel,
    workspacePath,
    openPaths,
    reveal,
    onLSPStatusChange,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const [isReady, setIsReady] = useState(false);

  // 回调 ref：初始化 effect 依赖为空，只在挂载时注册一次监听器/命令。若直接闭包捕获
  // onContentChange/onSave，会永久绑定挂载那一刻的版本（P0-4 陈旧闭包：切 tab 后所有
  // 编辑/保存都被路由到第一个打开的文件，破坏未保存内容）。用 ref 保存最新回调，
  // 监听器内调 ref.current，保证永远走「当前 active 文件」的 action。
  const onContentChangeRef = useRef(onContentChange);
  const onSaveRef = useRef(onSave);
  onContentChangeRef.current = onContentChange;
  onSaveRef.current = onSave;
  const minimapRef = useRef(minimap);
  minimapRef.current = minimap;
  const syncMinimapRef = useRef<() => void>(() => undefined);
  // 程序化变更抑制：切 tab 时用 setValue 写入新文件内容会触发 onDidChangeModelContent，
  // 若不抑制会把「新文件内容」当成用户输入回写到当前 active（数据破坏）并产生假 dirty。
  const isProgrammaticChangeRef = useRef(false);
  // 每文件独立 model：切 tab 用 setModel 而不是在同一 model 上 setValue，undo/选区才互不污染。
  const modelsRef = useRef<Map<string, monaco.editor.ITextModel>>(new Map());
  /** 重新读取一遍诊断并写入 store（编辑器挂载后才有实际内容） */
  const publishMarkersRef = useRef<() => void>(() => undefined);

  // 向父组件暴露真实编辑器文本（菜单/命令面板保存据此取当前内容，而非陈旧 state）。
  useImperativeHandle(
    ref,
    () => ({
      getValue: () => editorRef.current?.getValue() ?? "",
      setValue: (v: string) => editorRef.current?.setValue(v),
    }),
    [],
  );

  // 行内 AI 编辑：打开时记下是哪个文件的哪一段
  const [inlineEdit, setInlineEdit] = useState<{
    /** 每次打开都不同：在别处再按一次 ⌘K 是新的一次，不能沿用上一处的要求和结果 */
    id: number;
    model: monaco.editor.ITextModel;
    /** 那一段现在在哪里：前面的内容增减时由 Monaco 跟着移动 */
    place: monaco.editor.IEditorDecorationsCollection;
    code: string;
    firstLine: number;
    position: { top: number; left: number };
  } | null>(null);
  useEffect(() => () => inlineEdit?.place.clear(), [inlineEdit]);
  // 换了文件就关掉：结果是给原来那个文件的
  useEffect(() => setInlineEdit(null), [file?.path]);

  // LSP 语言服务器集成 - 提供定义跳转/Hover/诊断
  const lspState = useLSP(editorRef.current, { workspacePath, enabled: !!workspacePath });
  useEffect(() => {
    onLSPStatusChange?.({ connected: lspState.connected, language: lspState.language });
  }, [lspState.connected, lspState.language, onLSPStatusChange]);

  // 注册 Ghost Text 补全提供者（流式补全 via IPC）
  useEffect(() => {
    // 行内补全第一期关闭：不注册提供者，就不会向主进程发补全请求
    if (!enableGhostText || !isInlineCompletionAvailable()) return;

    inlineCompletionDisposable?.dispose();
    inlineCompletionDisposable = registerStreamingCompletionProvider(
      () => file?.path || "",
      editorRef as { current: monaco.editor.IStandaloneCodeEditor | null },
      (source) => log.debug("Ghost text accepted:", source),
    );
    return () => {
      inlineCompletionDisposable?.dispose();
      inlineCompletionDisposable = null;
    };
  }, [enableGhostText, file?.path]);

  // 初始化编辑器
  useEffect(() => {
    if (!containerRef.current) return;

    const editor = monaco.editor.create(containerRef.current, {
      model: file ? createFileModel(file) : null,
      theme: "mindcode-dark",
      // 中文逗号是正常标点，只豁免这个字符，保留其余易混淆字符和不可见字符提示。
      unicodeHighlight: { allowedCharacters: { "，": true } },
      readOnly,
      minimap: {
        // 开不开由 syncMinimap 按宽度决定
        enabled: false,
        scale: 1,
        showSlider: "mouseover",
        renderCharacters: false, // 使用色块而非字符，更清晰
        maxColumn: 80,
        side: "right",
      },
      // 补全说明、悬停提示用 fixed 定位，不会被编辑器的边缘裁掉
      fixedOverflowWidgets: true,
      lineNumbers,
      wordWrap,
      fontSize,
      lineHeight: Math.round(fontSize * 1.5),
      fontFamily: "'JetBrains Mono', 'Geist Mono', 'SF Mono', Menlo, Monaco, Consolas, monospace",
      scrollbar: { verticalScrollbarSize: 6, horizontalScrollbarSize: 6, useShadows: false },
      fontLigatures: true,
      renderWhitespace: "selection",
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      cursorBlinking: "smooth",
      cursorSmoothCaretAnimation: "on",
      automaticLayout: true,
      padding: { top: 8, bottom: 8 }, // 紧凑 padding
      bracketPairColorization: { enabled: true },
      guides: {
        bracketPairs: true,
        indentation: true,
        highlightActiveIndentation: true,
      },
      suggest: {
        showKeywords: true,
        showSnippets: true,
        showClasses: true,
        showFunctions: true,
        showVariables: true,
        showConstants: true,
      },
      quickSuggestions: {
        other: true,
        comments: false,
        strings: false,
      },
      inlineSuggest: {
        // Ghost Text 配置 (Cursor 风格)
        enabled: true,
        mode: "subwordSmart", // 智能子词匹配
        showToolbar: "always", // 始终显示工具栏（接受/拒绝）
        suppressSuggestions: false, // 不抑制普通建议
        keepOnBlur: false, // 失焦时隐藏
      },
      tabCompletion: "off", // 禁用普通 Tab 补全，由 inline suggest 接管
      acceptSuggestionOnEnter: "off", // Enter 不接受，避免冲突
    });

    editorRef.current = editor;
    if (file?.path) {
      const initialModel = editor.getModel();
      if (initialModel) modelsRef.current.set(file.path, initialModel);
    }
    setIsReady(true);

    // 小地图：设置里打开、而且编辑器够宽才显示。宽度跨过界线才设置一次
    let minimapShown: boolean | null = null;
    const syncMinimap = (width = editor.getLayoutInfo().width): void => {
      const show = minimapRef.current && width >= MINIMAP_MIN_WIDTH;
      if (show === minimapShown) return;
      minimapShown = show;
      editor.updateOptions({ minimap: { enabled: show } });
    };
    syncMinimapRef.current = syncMinimap;
    syncMinimap();
    const layoutDisposable = editor.onDidLayoutChange((info) => syncMinimap(info.width));

    // 监听光标位置变化
    const cursorDisposable = editor.onDidChangeCursorPosition((e) => {
      onCursorPositionChange?.(e.position.lineNumber, e.position.column);
    });
    // 初始位置
    const pos = editor.getPosition();
    if (pos) onCursorPositionChange?.(pos.lineNumber, pos.column);

    // 编辑器配色由这里负责：挂载时按当前主题设置一次，之后跟随 theme-changed 事件。
    // 默认主题用固定的 Obsidian 配色，其他主题从当前生效的 --mc-* 变量生成。
    const applyEditorTheme = (themeId: string): void => {
      if (themeId !== DEFAULT_THEME_ID) {
        const style = getComputedStyle(document.documentElement);
        monaco.editor.defineTheme(
          monacoThemeName(themeId),
          buildMonacoTheme((name) => style.getPropertyValue(name).trim()),
        );
      }
      monaco.editor.setTheme(monacoThemeName(themeId));
    };
    applyEditorTheme(document.documentElement.getAttribute("data-theme") ?? DEFAULT_THEME_ID);
    const handleThemeChange = (event: CustomEvent<{ themeId: string }>): void => {
      applyEditorTheme(event.detail.themeId);
    };
    window.addEventListener("theme-changed", handleThemeChange as EventListener);

    // 诊断：供状态栏显示错误 / 警告数、“问题”面板列出明细。
    // 只统计仍然打开的文件。
    const publishMarkers = (): void => {
      const markers = monaco.editor.getModelMarkers({});
      const pathByUri = new Map<string, string>();
      if (markers.length > 0) {
        for (const [path, model] of modelsRef.current) {
          if (!model.isDisposed()) pathByUri.set(model.uri.toString(), path);
        }
      }
      useMarkerStore.getState().setProblems(toProblems(markers, (uri) => pathByUri.get(uri)));
    };
    publishMarkersRef.current = publishMarkers;
    publishMarkers();
    const markerSubscription = monaco.editor.onDidChangeMarkers(publishMarkers);

    // 内容变化监听（调用 ref.current 保证永远走当前 active 的 onContentChange；
    // 程序化变更（切 tab 的 setValue）不回写，避免破坏内容与假 dirty）。
    const disposable = editor.onDidChangeModelContent(() => {
      if (isProgrammaticChangeRef.current) return;
      const content = editor.getValue();
      onContentChangeRef.current?.(content);
    });

    // 保存快捷键（同样走 ref.current，避免陈旧闭包把内容存到别的 tab）
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const content = editor.getValue();
      onSaveRef.current?.(content);
    });

    // ========== 补全快捷键 (Cursor 风格) ==========
    // Tab - 接受 inline completion (最高优先级)
    editor.addAction({
      id: "mindcode.acceptInlineCompletion",
      label: "Accept Inline Completion",
      keybindings: [monaco.KeyCode.Tab],
      precondition: "inlineSuggestionVisible", // 仅当 inline suggestion 可见时
      run: (ed) => {
        ed.trigger("mindcode", "editor.action.inlineSuggest.commit", {});
      },
    });
    // Esc - 取消 inline completion
    editor.addAction({
      id: "mindcode.cancelInlineCompletion",
      label: "Cancel Inline Completion",
      keybindings: [monaco.KeyCode.Escape],
      precondition: "inlineSuggestionVisible",
      run: (ed) => {
        ed.trigger("mindcode", "editor.action.inlineSuggest.hide", {});
      },
    });
    // Alt+\ - 手动触发补全
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.Backslash, () => {
      if (currentFilePath) triggerInlineCompletion(editor, currentFilePath);
    });
    // Ctrl+Shift+Space - 备选触发
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Space, () => {
      if (currentFilePath) triggerInlineCompletion(editor, currentFilePath);
    });
    // Ctrl+Right - 按词接受
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.RightArrow, () =>
      acceptCompletionWord(editor),
    );
    // Ctrl+Shift+Right - 按行接受
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.RightArrow, () =>
      acceptCompletionLine(editor),
    );

    // ========== 编辑快捷键 ==========
    // Ctrl+K - 内联编辑
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK, () => {
      const model = editor.getModel();
      const selection = editor.getSelection();
      const cursor = editor.getPosition();
      if (!model || !selection || !cursor) return;
      // 没有选中内容时改当前行
      const line = cursor.lineNumber;
      const range = selection.isEmpty()
        ? new monaco.Range(line, 1, line, model.getLineMaxColumn(line))
        : selection;
      const below = editor.getScrolledVisiblePosition({
        lineNumber: range.endLineNumber,
        column: range.endColumn,
      });
      const beside = editor.getScrolledVisiblePosition({
        lineNumber: range.startLineNumber,
        column: range.startColumn,
      });
      // 紧挨着这一段打的字也算进来：那样就和原文对不上，不会写入
      const stickiness = monaco.editor.TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges;
      const place = editor.createDecorationsCollection([{ range, options: { stickiness } }]);
      setInlineEdit((previous) => ({
        id: (previous?.id ?? 0) + 1,
        model,
        place,
        code: model.getValueInRange(range),
        firstLine: range.startLineNumber,
        // 贴在选区下面；选区末尾不在屏幕上时交给组件往回挪
        position: {
          top: below ? below.top + below.height + 4 : editor.getLayoutInfo().height,
          left: beside?.left ?? 0,
        },
      }));
    });

    return () => {
      cursorDisposable.dispose();
      layoutDisposable.dispose();
      disposable.dispose();
      for (const model of modelsRef.current.values()) {
        try {
          model.dispose();
        } catch {
          /* already disposed */
        }
      }
      modelsRef.current.clear();
      editor.dispose();
      window.removeEventListener("theme-changed", handleThemeChange as EventListener);
      markerSubscription.dispose();
      useMarkerStore.getState().setProblems([]);
    };
  }, []);

  // 按文件切换独立 model；同一文件的外部内容更新才 setValue。
  useEffect(() => {
    if (!editorRef.current || !file) return;

    currentFilePath = file.path;
    const editor = editorRef.current;
    const language = file.language || getLanguageFromPath(file.path);
    let model = modelsRef.current.get(file.path);
    if (!model || model.isDisposed()) {
      model = createFileModel({ path: file.path, content: file.content, language });
      modelsRef.current.set(file.path, model);
    }

    if (editor.getModel() !== model) {
      isProgrammaticChangeRef.current = true;
      try {
        editor.setModel(model);
      } finally {
        isProgrammaticChangeRef.current = false;
      }
    }

    monaco.editor.setModelLanguage(model, language);

    // 后台标签也可能因 Git 放弃更改而重载。内容未变时保留 undo。
    if (model.getValue() !== file.content) {
      isProgrammaticChangeRef.current = true;
      try {
        model.setValue(file.content);
      } finally {
        isProgrammaticChangeRef.current = false;
      }
    }
  }, [file?.path, file?.content, file?.language]);

  // 标签关掉后释放它的模型：内容不再留在内存里（重开时读到的是磁盘上的内容），诊断也随之消失。
  // 放在上面的切换逻辑之后执行，这时编辑器显示的已经是当前文件的模型。
  const openKey = openPaths ? openPaths.join("\n") : null;
  useEffect(() => {
    if (openKey === null) return;
    const open = new Set(openKey.split("\n"));
    let released = false;
    for (const [path, model] of modelsRef.current) {
      if (open.has(path) || path === file?.path || editorRef.current?.getModel() === model)
        continue;
      try {
        model.dispose();
      } catch {
        /* already disposed */
      }
      modelsRef.current.delete(path);
      released = true;
    }
    if (released) publishMarkersRef.current();
  }, [openKey, file?.path]);

  // 定位请求：等当前文件就是目标文件时，滚动到那一行并把光标放过去
  const handledRevealRef = useRef<number | null>(null);
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !reveal || reveal.path !== file?.path) return;
    if (handledRevealRef.current === reveal.nonce) return;
    handledRevealRef.current = reveal.nonce;
    editor.revealLineInCenter(reveal.line);
    editor.setPosition({ lineNumber: reveal.line, column: reveal.column });
    editor.focus();
  }, [reveal, file?.path]);

  // 更新编辑器选项
  useEffect(() => {
    if (!editorRef.current) return;
    editorRef.current.updateOptions({
      readOnly,
      lineNumbers,
      wordWrap,
      fontSize,
      lineHeight: Math.round(fontSize * 1.5),
    });
    editorRef.current.getModel()?.updateOptions({ tabSize, insertSpaces });
    syncMinimapRef.current();
  }, [
    readOnly,
    minimap,
    lineNumbers,
    wordWrap,
    fontSize,
    tabSize,
    insertSpaces,
    file?.path,
    file?.language,
  ]);

  const closeInlineEdit = useCallback((): void => {
    setInlineEdit(null);
    editorRef.current?.focus();
  }, []);

  /** 写回当初选中的那一段。这期间那段代码如果被改过就不写，位置已经对不上了 */
  const applyInlineEdit = useCallback(
    (newCode: string): void => {
      const editor = editorRef.current;
      if (!editor || !inlineEdit) return;
      const { model, place, code } = inlineEdit;
      const range = place.getRange(0);
      if (editor.getModel() !== model || !range || model.getValueInRange(range) !== code) {
        window.alert("选中的代码在这期间被改动过，没有写入。请重新选中再试。");
        return;
      }
      // 单独算一步：撤销一次正好回到写入之前，不会连带撤掉之前打的字
      editor.pushUndoStop();
      editor.executeEdits("inline-edit", [{ range, text: newCode, forceMoveMarkers: true }]);
      editor.pushUndoStop();
      closeInlineEdit();
    },
    [inlineEdit, closeInlineEdit],
  );

  const ask = useAskTarget();
  const askAI = useCallback(
    (
      prompt: string,
      callbacks: {
        onToken: (token: string) => void;
        onComplete: (result: string) => void;
        onError: (error: string) => void;
      },
    ): (() => void) => {
      const stream = window.mindcode?.ai?.chatStream;
      if (!stream) {
        callbacks.onError("当前环境没有可用的 AI 接口");
        return () => undefined;
      }
      if (!ask) {
        callbacks.onError("请先在 Ask 模式选择模型和供应商");
        return () => undefined;
      }
      return stream(ask.id, [{ role: "user", content: prompt }], callbacks);
    },
    [ask],
  );

  // 获取当前语言
  const currentLanguage = file?.language || getLanguageFromPath(file?.path || "");

  return (
    <div className="code-editor-container" data-testid="code-editor">
      <div ref={containerRef} className="code-editor" />
      {!isReady && (
        <div className="code-editor-loading">
          <div className="loading-spinner" />
          <span>正在加载编辑器…</span>
        </div>
      )}

      {inlineEdit && (
        <InlineEditWidget
          key={inlineEdit.id}
          position={inlineEdit.position}
          selectedCode={inlineEdit.code}
          firstLine={inlineEdit.firstLine}
          language={currentLanguage}
          onClose={closeInlineEdit}
          onApply={applyInlineEdit}
          source={ask ? ask.provider + " · " + ask.name : "请先在 Ask 选择模型"}
          onAsk={askAI}
        />
      )}
    </div>
  );
});

export default CodeEditor;
