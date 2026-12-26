/**
 * M5 回归：CodeEditor 回调 ref + 程序化 setValue 抑制 + 每文件独立 model。
 * 不启动真实 Monaco；用可触发的假 editor/model 验证接线。
 */
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, act } from "@testing-library/react";

type Listener = () => void;

interface FakeRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

interface FakeModel {
  updateOptions: ReturnType<typeof vi.fn>;
  uri: { toString: () => string };
  getLineMaxColumn: (line: number) => number;
  getValueInRange: (range: FakeRange) => string;
  getValue: () => string;
  setValue: (v: string) => void;
  isDisposed: () => boolean;
  dispose: () => void;
}

interface FakeEditor {
  getValue: () => string;
  setValue: (v: string) => void;
  getModel: () => FakeModel;
  setModel: (m: FakeModel) => void;
  getPosition: () => { lineNumber: number; column: number };
  getSelection: () => { isEmpty: () => boolean } & Partial<FakeRange>;
  onDidChangeCursorPosition: (
    cb: (e: { position: { lineNumber: number; column: number } }) => void,
  ) => {
    dispose: () => void;
  };
  onDidChangeModelContent: (cb: Listener) => { dispose: () => void };
  addCommand: (key: number, cb: () => void) => void;
  addAction: ReturnType<typeof vi.fn>;
  updateOptions: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  getScrolledVisiblePosition: () => { top: number; left: number; height: number };
  trigger: ReturnType<typeof vi.fn>;
  executeEdits: ReturnType<typeof vi.fn>;
  pushUndoStop: ReturnType<typeof vi.fn>;
  createDecorationsCollection: (list: { range: FakeRange }[]) => {
    getRange: () => FakeRange;
    clear: () => void;
  };
  revealLineInCenter: ReturnType<typeof vi.fn>;
  setPosition: ReturnType<typeof vi.fn>;
  getLayoutInfo: () => { width: number; height: number };
  onDidLayoutChange: (cb: (info: { width: number }) => void) => { dispose: () => void };
}

interface EditorHarness {
  editor: FakeEditor;
  contentListeners: Listener[];
  saveHandler: (() => void) | null;
  fireInlineEdit: () => void;
  fireUserEdit: (next: string) => void;
  fireSave: () => void;
}

const harness: { current: EditorHarness | null } = { current: null };
/** Monaco 跟踪的那段范围：前面的内容增减时会跟着移动，由测试直接设定 */
const tracked: { range: FakeRange } = { range: null as unknown as FakeRange };
/** 编辑器的宽度，以及它变化时通知谁 */
const layout = vi.hoisted(() => ({
  width: 900,
  listener: null as null | ((info: { width: number }) => void),
}));

/** 一段范围在文本里的起止位置 */
function offsets(text: string, r: FakeRange): [number, number] {
  const at = (line: number, column: number): number =>
    text
      .split("\n")
      .slice(0, line - 1)
      .reduce((sum, l) => sum + l.length + 1, 0) +
    column -
    1;
  return [at(r.startLineNumber, r.startColumn), at(r.endLineNumber, r.endColumn)];
}

let modelCount = 0;
function createFakeModel(initial: string): FakeModel {
  let value = initial;
  let disposed = false;
  const address = `inmemory://model/${++modelCount}`;
  return {
    updateOptions: vi.fn(),
    uri: { toString: () => address },
    getLineMaxColumn: (line) => value.split("\n")[line - 1].length + 1,
    getValueInRange: (range) => value.slice(...offsets(value, range)),
    getValue: () => value,
    setValue: (v: string) => {
      value = v;
      harness.current?.contentListeners.forEach((l) => l());
    },
    isDisposed: () => disposed,
    dispose: () => {
      disposed = true;
    },
  };
}

vi.mock("monaco-editor/esm/vs/editor/editor.worker?worker", () => ({ default: vi.fn() }));
vi.mock("monaco-editor/esm/vs/language/json/json.worker?worker", () => ({ default: vi.fn() }));
vi.mock("monaco-editor/esm/vs/language/css/css.worker?worker", () => ({ default: vi.fn() }));
vi.mock("monaco-editor/esm/vs/language/html/html.worker?worker", () => ({ default: vi.fn() }));
vi.mock("monaco-editor/esm/vs/language/typescript/ts.worker?worker", () => ({ default: vi.fn() }));

vi.mock("monaco-editor", () => {
  const KeyMod = { CtrlCmd: 2048 };
  const KeyCode = { KeyS: 49, KeyK: 41, Tab: 2, Escape: 9 };
  return {
    Uri: { file: (path: string) => ({ path }) },
    KeyMod,
    KeyCode,
    Range: class Range {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
    editor: {
      TrackedRangeStickiness: { AlwaysGrowsWhenTypingAtEdges: 0 },
      defineTheme: vi.fn(),
      setTheme: vi.fn(),
      getModelMarkers: vi.fn(() => []),
      onDidChangeMarkers: vi.fn(() => ({ dispose: vi.fn() })),
      setModelLanguage: vi.fn(),
      createModel: vi.fn((value: string) => createFakeModel(value)),
      create: vi.fn((_el: unknown, opts?: { model?: FakeModel }) => {
        const contentListeners: Listener[] = [];
        let model = opts?.model ?? createFakeModel("");
        let saveHandler: (() => void) | null = null;
        let inlineEditHandler: (() => void) | null = null;
        const editor: FakeEditor = {
          getValue: () => model.getValue(),
          setValue: (v: string) => {
            model.setValue(v);
          },
          getModel: () => model,
          setModel: (m: FakeModel) => {
            model = m;
          },
          getPosition: () => ({ lineNumber: 1, column: 1 }),
          getSelection: () => ({ isEmpty: () => true }),
          onDidChangeCursorPosition: (cb) => {
            cb({ position: { lineNumber: 1, column: 1 } });
            return { dispose: vi.fn() };
          },
          onDidChangeModelContent: (cb) => {
            contentListeners.push(cb);
            return { dispose: vi.fn() };
          },
          addCommand: (key, cb) => {
            if (key === KeyMod.CtrlCmd + KeyCode.KeyS || key === (KeyMod.CtrlCmd | KeyCode.KeyS)) {
              saveHandler = cb;
            }
            if (key === (KeyMod.CtrlCmd | KeyCode.KeyK)) inlineEditHandler = cb;
          },
          addAction: vi.fn(),
          updateOptions: vi.fn(),
          dispose: vi.fn(),
          focus: vi.fn(),
          getScrolledVisiblePosition: () => ({ top: 0, left: 0, height: 18 }),
          trigger: vi.fn(),
          executeEdits: vi.fn((_source: string, edits: { range: FakeRange; text: string }[]) => {
            const [{ range, text }] = edits;
            const [from, to] = offsets(model.getValue(), range);
            model.setValue(model.getValue().slice(0, from) + text + model.getValue().slice(to));
          }),
          pushUndoStop: vi.fn(),
          createDecorationsCollection: ([{ range }]) => {
            tracked.range = range;
            return { getRange: () => tracked.range, clear: vi.fn() };
          },
          revealLineInCenter: vi.fn(),
          setPosition: vi.fn(),
          getLayoutInfo: () => ({ width: layout.width, height: 600 }),
          onDidLayoutChange: (cb) => {
            layout.listener = cb;
            return { dispose: vi.fn() };
          },
        };
        harness.current = {
          editor,
          contentListeners,
          get saveHandler() {
            return saveHandler;
          },
          fireUserEdit: (next: string) => {
            model.setValue(next);
          },
          fireSave: () => {
            saveHandler?.();
          },
          fireInlineEdit: () => inlineEditHandler?.(),
        };
        return editor;
      }),
    },
    languages: {
      register: vi.fn(),
      typescript: {
        typescriptDefaults: {
          getCompilerOptions: () => ({}),
          setCompilerOptions: vi.fn(),
          getDiagnosticsOptions: () => ({}),
          setDiagnosticsOptions: vi.fn(),
        },
        JsxEmit: { Preserve: 1 },
      },
    },
  };
});

vi.mock("../../../renderer/hooks/useLSP", () => ({
  useLSP: () => ({ connected: false, language: null, diagnostics: new Map() }),
}));

const { registerGhostText, completionAvailable } = vi.hoisted(() => ({
  registerGhostText: vi.fn(() => ({ dispose: vi.fn() })),
  completionAvailable: { value: false },
}));
vi.mock("../../../shared/models/catalog", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isInlineCompletionAvailable: (): boolean => completionAvailable.value,
}));
vi.mock("../../../renderer/services/streamingCompletionProvider", () => ({
  registerStreamingCompletionProvider: registerGhostText,
}));

vi.mock("../../../renderer/services/inlineCompletionProvider", () => ({
  triggerInlineCompletion: vi.fn(),
  acceptCompletionWord: vi.fn(),
  acceptCompletionLine: vi.fn(),
}));

vi.mock("../../../renderer/services/completionService", () => ({
  completionService: { getCompletion: vi.fn(), cancel: vi.fn() },
}));

/** 行内 AI 编辑的界面另有测试；这里只看编辑器把什么交给它、接受之后写到哪里 */
const widget = vi.hoisted(() => ({
  /** 一共打开过几次（同一个实例换参数不算） */
  opened: 0,
  props: null as null | {
    selectedCode: string;
    firstLine: number;
    onApply: (code: string) => void;
    onAsk: (prompt: string, callbacks: object) => () => void;
  },
}));
vi.mock("../../../renderer/components/InlineEditWidget", () => ({
  InlineEditWidget: (props: NonNullable<typeof widget.props>) => {
    widget.props = props;
    React.useEffect(() => void widget.opened++, []);
    return <div data-testid="inline-edit" />;
  },
}));

vi.mock("../../../renderer/utils/logger", () => ({
  createNamedLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import * as monaco from "monaco-editor";
import { CodeEditor } from "../../../renderer/components/CodeEditor";
import { useMarkerStore } from "../../../renderer/stores/useMarkerStore";

describe("CodeEditor M5 回调与抑制", () => {
  beforeEach(() => {
    harness.current = null;
  });

  it("内容变化始终调用最新的 onContentChange，而不是挂载时的闭包", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(
      <CodeEditor file={{ path: "/ws/A.ts", content: "A0" }} onContentChange={first} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(harness.current).toBeTruthy();

    act(() => {
      harness.current!.fireUserEdit("A1");
    });
    expect(first).toHaveBeenCalledWith("A1");

    rerender(<CodeEditor file={{ path: "/ws/A.ts", content: "A1" }} onContentChange={second} />);
    first.mockClear();
    second.mockClear();

    act(() => {
      harness.current!.fireUserEdit("A2");
    });
    expect(second).toHaveBeenCalledWith("A2");
    expect(first).not.toHaveBeenCalled();
  });

  it("TSX 首次打开和切换都保留后缀，后台重载后显示新内容和当前缩进", async () => {
    const monaco = await import("monaco-editor");
    const file = { path: "/ws/a.tsx", content: "<main />" };
    const { rerender } = render(<CodeEditor file={file} />);
    expect(monaco.editor.createModel).toHaveBeenCalledWith(file.content, "typescript", {
      path: file.path,
    });
    rerender(<CodeEditor file={{ path: "/ws/b.tsx", content: "<div />" }} />);
    expect(monaco.editor.createModel).toHaveBeenCalledWith("<div />", "typescript", {
      path: "/ws/b.tsx",
    });
    rerender(
      <CodeEditor
        file={{ ...file, content: "<nav />" }}
        tabSize={6}
        fontSize={22}
        wordWrap="on"
        lineNumbers="off"
      />,
    );
    const editor = harness.current!.editor;
    expect(editor.getValue()).toBe("<nav />");
    expect(editor.getModel().updateOptions).toHaveBeenCalledWith({
      tabSize: 6,
      insertSpaces: true,
    });
    expect(editor.updateOptions).toHaveBeenCalledWith(
      expect.objectContaining({ fontSize: 22, wordWrap: "on", lineNumbers: "off" }),
    );
  });

  it("Ctrl+S 走最新 onSave", async () => {
    const firstSave = vi.fn();
    const secondSave = vi.fn();
    const { rerender } = render(
      <CodeEditor file={{ path: "/ws/A.ts", content: "A0" }} onSave={firstSave} />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    rerender(
      <CodeEditor
        file={{ path: "/ws/A.ts", content: "A0" }}
        onSave={secondSave}
        onContentChange={vi.fn()}
      />,
    );

    act(() => {
      harness.current!.editor.setValue("A-saved");
      harness.current!.contentListeners.length = 0;
      harness.current!.fireSave();
    });
    expect(secondSave).toHaveBeenCalledWith("A-saved");
    expect(firstSave).not.toHaveBeenCalled();
  });

  it("同一文件程序化更新 content 不回写 onContentChange（假 dirty 抑制）", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CodeEditor file={{ path: "/ws/A.ts", content: "orig" }} onContentChange={onChange} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    onChange.mockClear();

    rerender(
      <CodeEditor file={{ path: "/ws/A.ts", content: "from-parent" }} onContentChange={onChange} />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(onChange).not.toHaveBeenCalled();
    expect(harness.current!.editor.getValue()).toBe("from-parent");
  });

  it("切到另一文件时切换独立 model，且 setModel 不触发 onContentChange", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CodeEditor file={{ path: "/ws/A.ts", content: "AAA" }} onContentChange={onChange} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const modelA = harness.current!.editor.getModel();

    onChange.mockClear();
    rerender(<CodeEditor file={{ path: "/ws/B.ts", content: "BBB" }} onContentChange={onChange} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(onChange).not.toHaveBeenCalled();
    const modelB = harness.current!.editor.getModel();
    expect(modelB).not.toBe(modelA);
    expect(modelB.getValue()).toBe("BBB");

    rerender(<CodeEditor file={{ path: "/ws/A.ts", content: "AAA" }} onContentChange={onChange} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(harness.current!.editor.getModel()).toBe(modelA);
    expect(harness.current!.editor.getValue()).toBe("AAA");
  });
});

describe("CodeEditor 的诊断与定位", () => {
  const markersOf = (models: FakeModel[]): unknown[] =>
    models.map((model, i) => ({
      resource: model.uri,
      severity: 8,
      message: `错误 ${i + 1}`,
      startLineNumber: i + 1,
      startColumn: 1,
    }));

  beforeEach(() => {
    harness.current = null;
    useMarkerStore.getState().setProblems([]);
    vi.mocked(monaco.editor.getModelMarkers).mockReturnValue([]);
  });

  async function openTwoFiles(): Promise<{
    rerender: (ui: React.ReactElement) => void;
    modelA: FakeModel;
    modelB: FakeModel;
  }> {
    const both = ["/ws/A.ts", "/ws/B.ts"];
    const { rerender } = render(
      <CodeEditor file={{ path: "/ws/A.ts", content: "A" }} openPaths={both} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const modelA = harness.current!.editor.getModel();
    rerender(<CodeEditor file={{ path: "/ws/B.ts", content: "B" }} openPaths={both} />);
    await act(async () => {
      await Promise.resolve();
    });
    const modelB = harness.current!.editor.getModel();
    return { rerender, modelA, modelB };
  }

  /** 让编辑器重新读取一遍诊断（真实环境里由 Monaco 的 onDidChangeMarkers 触发） */
  function fireMarkersChanged(): void {
    const calls = vi.mocked(monaco.editor.onDidChangeMarkers).mock.calls;
    const listener = calls[calls.length - 1][0] as () => void;
    act(() => listener());
  }

  it("两个打开的文件各有诊断时都列出", async () => {
    const { modelA, modelB } = await openTwoFiles();
    vi.mocked(monaco.editor.getModelMarkers).mockReturnValue(markersOf([modelA, modelB]) as never);
    fireMarkersChanged();
    expect(useMarkerStore.getState().problems.map((p) => p.file)).toEqual(["/ws/A.ts", "/ws/B.ts"]);
    expect(useMarkerStore.getState().errors).toBe(2);
  });

  it("关掉一个标签后，它的模型被释放，它的问题和计数一起消失", async () => {
    const { rerender, modelA, modelB } = await openTwoFiles();
    vi.mocked(monaco.editor.getModelMarkers).mockReturnValue(markersOf([modelA, modelB]) as never);
    fireMarkersChanged();

    // 关掉 A：只剩 B 开着
    rerender(<CodeEditor file={{ path: "/ws/B.ts", content: "B" }} openPaths={["/ws/B.ts"]} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(modelA.isDisposed()).toBe(true);
    expect(modelB.isDisposed()).toBe(false);
    expect(useMarkerStore.getState().problems.map((p) => p.file)).toEqual(["/ws/B.ts"]);
    expect(useMarkerStore.getState().errors).toBe(1);
  });

  it("重新打开刚关掉的文件时用的是新内容，而不是关掉前留在内存里的旧模型", async () => {
    const { rerender } = await openTwoFiles();
    rerender(<CodeEditor file={{ path: "/ws/B.ts", content: "B" }} openPaths={["/ws/B.ts"]} />);
    await act(async () => {
      await Promise.resolve();
    });
    rerender(
      <CodeEditor
        file={{ path: "/ws/A.ts", content: "磁盘上的新内容" }}
        openPaths={["/ws/A.ts", "/ws/B.ts"]}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(harness.current!.editor.getValue()).toBe("磁盘上的新内容");
  });

  it("要求定位到某一行：当前文件就是它时，滚动到该行并把光标放过去", async () => {
    const { rerender } = render(<CodeEditor file={{ path: "/ws/A.ts", content: "A" }} />);
    await act(async () => {
      await Promise.resolve();
    });
    const { editor } = harness.current!;
    rerender(
      <CodeEditor
        file={{ path: "/ws/A.ts", content: "A" }}
        reveal={{ path: "/ws/A.ts", line: 12, column: 5, nonce: 1 }}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(editor.revealLineInCenter).toHaveBeenCalledWith(12);
    expect(editor.setPosition).toHaveBeenCalledWith({ lineNumber: 12, column: 5 });
    expect(editor.focus).toHaveBeenCalled();
  });

  it("定位请求指向别的文件时先不动，等切到那个文件再定位", async () => {
    const reveal = { path: "/ws/B.ts", line: 3, column: 1, nonce: 1 };
    const { rerender } = render(
      <CodeEditor file={{ path: "/ws/A.ts", content: "A" }} reveal={reveal} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const { editor } = harness.current!;
    expect(editor.revealLineInCenter).not.toHaveBeenCalled();
    rerender(<CodeEditor file={{ path: "/ws/B.ts", content: "B" }} reveal={reveal} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(editor.revealLineInCenter).toHaveBeenCalledWith(3);
  });
});

describe("CodeEditor 的编辑器配色", () => {
  const root = document.documentElement;
  const lastTheme = async (): Promise<unknown> => {
    const monaco = await import("monaco-editor");
    return vi.mocked(monaco.editor.setTheme).mock.calls.at(-1)?.[0];
  };

  beforeEach(async () => {
    harness.current = null;
    root.removeAttribute("data-theme");
    root.removeAttribute("data-theme-type");
    const monaco = await import("monaco-editor");
    vi.mocked(monaco.editor.setTheme).mockClear();
    vi.mocked(monaco.editor.defineTheme).mockClear();
  });

  it("默认主题下挂载后用 Obsidian 配色", async () => {
    render(<CodeEditor file={{ path: "/ws/A.ts", content: "A0" }} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(await lastTheme()).toBe("mindcode-dark");
  });

  it("启动时已是其他主题：挂载后就用该主题的配色，不必等下一次切换", async () => {
    root.setAttribute("data-theme", "dracula");
    root.setAttribute("data-theme-type", "dark");
    render(<CodeEditor file={{ path: "/ws/A.ts", content: "A0" }} />);
    await act(async () => {
      await Promise.resolve();
    });
    const monaco = await import("monaco-editor");
    expect(vi.mocked(monaco.editor.defineTheme).mock.calls.map((c) => c[0])).toContain(
      "mindcode-dracula",
    );
    expect(await lastTheme()).toBe("mindcode-dracula");
  });

  it("切到其他主题再切回默认，最后生效的是 Obsidian 配色", async () => {
    render(<CodeEditor file={{ path: "/ws/A.ts", content: "A0" }} />);
    await act(async () => {
      await Promise.resolve();
    });
    const change = (themeId: string, type: string): void => {
      act(() => {
        window.dispatchEvent(new CustomEvent("theme-changed", { detail: { themeId, type } }));
      });
    };
    change("github-light", "light");
    expect(await lastTheme()).toBe("mindcode-github-light");
    change("mindcode-dark", "dark");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(await lastTheme()).toBe("mindcode-dark");
  });
});

describe("CodeEditor 行内补全开关", () => {
  beforeEach(() => {
    registerGhostText.mockClear();
  });

  it("行内补全关闭时不注册 Ghost Text 提供者", () => {
    completionAvailable.value = false;
    render(<CodeEditor file={{ path: "/ws/A.ts", content: "A" }} onContentChange={vi.fn()} />);
    expect(registerGhostText).not.toHaveBeenCalled();
  });

  it("行内补全开放时才注册", () => {
    completionAvailable.value = true;
    render(<CodeEditor file={{ path: "/ws/A.ts", content: "A" }} onContentChange={vi.fn()} />);
    expect(registerGhostText).toHaveBeenCalledTimes(1);
    completionAvailable.value = false;
  });
});

describe("行内 AI 编辑写回哪里", () => {
  const A = { path: "/ws/A.ts", content: "const a = 1;\nconst b = 2;" };
  const openWidget = async (): Promise<ReturnType<typeof render>> => {
    const view = render(<CodeEditor file={A} />);
    await act(async () => void (await Promise.resolve()));
    act(() => harness.current!.fireInlineEdit());
    return view;
  };

  beforeEach(() => {
    harness.current = null;
    widget.props = null;
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
  });

  it("没有选中内容时改当前行，接受后写回那一段并关闭", async () => {
    const { queryByTestId } = await openWidget();
    expect(widget.props?.selectedCode).toBe("const a = 1;");
    act(() => widget.props!.onApply("const a = 9;"));
    const [, edits] = harness.current!.editor.executeEdits.mock.calls[0];
    expect(edits[0]).toMatchObject({ text: "const a = 9;", range: { startLineNumber: 1 } });
    expect(queryByTestId("inline-edit")).toBeNull();
  });

  it("把那一段在文件里的起始行交给它，差异才能标对行号", async () => {
    const view = render(<CodeEditor file={A} />);
    await act(async () => void (await Promise.resolve()));
    harness.current!.editor.getPosition = () => ({ lineNumber: 2, column: 1 });
    act(() => harness.current!.fireInlineEdit());
    expect(widget.props?.selectedCode).toBe("const b = 2;");
    expect(widget.props?.firstLine).toBe(2);
    view.unmount();
  });

  const select = (r: FakeRange): void => {
    harness.current!.editor.getSelection = () => ({ ...r, isEmpty: () => false });
  };
  const range = (sl: number, sc: number, el: number, ec: number): FakeRange => ({
    startLineNumber: sl,
    startColumn: sc,
    endLineNumber: el,
    endColumn: ec,
  });

  it("选中了一段就只改那一段；前后各留一个撤销点，撤销一次正好回到写入之前", async () => {
    render(<CodeEditor file={A} />);
    await act(async () => void (await Promise.resolve()));
    select(range(1, 11, 2, 6));
    act(() => harness.current!.fireInlineEdit());
    expect(widget.props?.selectedCode).toBe("1;\nconst");
    act(() => widget.props!.onApply("9;\nlet"));
    const { editor } = harness.current!;
    expect(editor.getValue()).toBe("const a = 9;\nlet b = 2;");
    const [before, after] = editor.pushUndoStop.mock.invocationCallOrder;
    const [written] = editor.executeEdits.mock.invocationCallOrder;
    expect(before).toBeLessThan(written);
    expect(after).toBeGreaterThan(written);
  });

  it("等待期间上面多了一行：写到那一段现在的位置", async () => {
    await openWidget();
    tracked.range = range(2, 1, 2, 13);
    act(() => harness.current!.fireUserEdit("// 新加一行\nconst a = 1;\nconst b = 2;"));
    act(() => widget.props!.onApply("const a = 9;"));
    expect(harness.current!.editor.getValue()).toBe("// 新加一行\nconst a = 9;\nconst b = 2;");
  });

  it("打开着又在别处按 ⌘K：是新的一次，上一处的结果不会写到这一处", async () => {
    await openWidget();
    const before = widget.opened;
    harness.current!.editor.getPosition = () => ({ lineNumber: 2, column: 1 });
    act(() => harness.current!.fireInlineEdit());
    expect(widget.opened).toBe(before + 1);
    expect(widget.props?.selectedCode).toBe("const b = 2;");
  });

  it("那一段在等待期间被改过：不写入，说明原因，结果还留着", async () => {
    const { queryByTestId } = await openWidget();
    act(() => harness.current!.fireUserEdit("const a = 5;\nconst b = 2;"));
    act(() => widget.props!.onApply("const a = 9;"));
    expect(harness.current!.editor.executeEdits).not.toHaveBeenCalled();
    expect(window.alert).toHaveBeenCalledTimes(1);
    expect(queryByTestId("inline-edit")).toBeTruthy();
  });

  it("切到别的文件就关掉，结果不会写进别的文件", async () => {
    const { rerender, queryByTestId } = await openWidget();
    rerender(<CodeEditor file={{ path: "/ws/B.ts", content: "B" }} />);
    await act(async () => void (await Promise.resolve()));
    expect(queryByTestId("inline-edit")).toBeNull();
    expect(harness.current!.editor.executeEdits).not.toHaveBeenCalled();
  });
});

describe("窄编辑器里的小地图与浮层", () => {
  const minimapNow = (): boolean | undefined => {
    const calls = harness.current!.editor.updateOptions.mock.calls.map(([o]) => o.minimap?.enabled);
    return calls.filter((v) => v !== undefined).at(-1);
  };
  const resize = (width: number): void => {
    layout.width = width;
    act(() => layout.listener?.({ width }));
  };

  beforeEach(() => {
    harness.current = null;
    layout.width = 900;
  });

  it("窄于 560 时不显示小地图，把宽度让给代码；变宽后恢复", async () => {
    render(<CodeEditor file={{ path: "/ws/A.ts", content: "A" }} />);
    await act(async () => void (await Promise.resolve()));
    expect(minimapNow()).toBe(true);
    resize(500);
    expect(minimapNow()).toBe(false);
    resize(700);
    expect(minimapNow()).toBe(true);
    // 宽度没有跨过界线时不重复设置，避免“设置 → 重新布局 → 再设置”
    const count = harness.current!.editor.updateOptions.mock.calls.length;
    resize(720);
    expect(harness.current!.editor.updateOptions.mock.calls.length).toBe(count);
  });

  it("关掉小地图时，再宽也不显示", async () => {
    render(<CodeEditor file={{ path: "/ws/A.ts", content: "A" }} minimap={false} />);
    await act(async () => void (await Promise.resolve()));
    resize(1200);
    expect(minimapNow()).toBe(false);
  });

  it("补全、悬停等浮层不受编辑器边缘裁切", async () => {
    render(<CodeEditor file={{ path: "/ws/A.ts", content: "A" }} />);
    await act(async () => void (await Promise.resolve()));
    const options = vi.mocked(monaco.editor.create).mock.lastCall?.[1];
    expect(options).toMatchObject({ fixedOverflowWidgets: true });
  });
});
