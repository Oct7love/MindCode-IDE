/** Monaco 的主题是全局的：对比面板写死主题，会把旁边的编辑器一起改掉 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

const createDiffEditor = vi.hoisted(() =>
  vi.fn(() => ({ setModel: vi.fn(), dispose: vi.fn(), getModifiedEditor: vi.fn() })),
);
vi.mock("monaco-editor", () => ({
  editor: { createDiffEditor, createModel: vi.fn(() => ({ dispose: vi.fn() })) },
}));

import { DiffEditorPanel } from "../../../renderer/components/DiffEditorPanel";

const themeUsed = (): unknown =>
  (createDiffEditor.mock.calls.at(-1) as unknown as [unknown, { theme: string }])[1].theme;

describe("DiffEditorPanel 的主题", () => {
  afterEach(() => {
    cleanup();
    document.documentElement.removeAttribute("data-theme");
  });

  it("沿用当前主题，浅色主题下不会把编辑器切成深色", () => {
    document.documentElement.setAttribute("data-theme", "github-light");
    render(<DiffEditorPanel originalPath="a.ts" originalContent="a" modifiedContent="b" />);
    expect(themeUsed()).toBe("mindcode-github-light");
  });

  it("默认主题用 mindcode-dark", () => {
    render(<DiffEditorPanel originalPath="a.ts" originalContent="a" modifiedContent="b" />);
    expect(themeUsed()).toBe("mindcode-dark");
  });
});

it("按钮是中文，不显示没有实现的快捷键", () => {
  const { container } = render(
    <DiffEditorPanel originalPath="a.ts" originalContent="a" modifiedContent="b" />,
  );
  expect(container.textContent).toContain("应用");
  expect(container.innerHTML).not.toMatch(/Inline|Reject|Apply|Ctrl\+Enter|Esc/);
  cleanup();
});
