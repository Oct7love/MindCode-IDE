import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { StatusBar } from "../../../renderer/components/StatusBar";
import { NO_GIT, summarizeGit, type GitSummary } from "../../../renderer/hooks/useGitStatus";
import { useMarkerStore } from "../../../renderer/stores/useMarkerStore";
import { useAIStore, type EditorFile } from "../../../renderer/stores";
import { iconGlyphs } from "../styles/css-helpers";

vi.mock("../../../renderer/components/LSP", () => ({ LSPStatus: () => null }));

const FILE = {
  id: "a",
  path: "/ws/a.ts",
  name: "a.ts",
  content: "",
  encoding: "utf8",
} as unknown as EditorFile;

const CHANGED = summarizeGit("main", [
  { path: "a.ts", status: "M", staged: true },
  { path: "b.ts", status: "M", staged: false },
  { path: "c.ts", status: "??", staged: false },
]);

function renderBar(props: { git?: GitSummary; zoomPercent?: number; file?: EditorFile } = {}) {
  return render(
    <StatusBar
      activeFile={"file" in props ? props.file : FILE}
      zoomPercent={props.zoomPercent ?? 100}
      cursorPosition={{ line: 10, column: 5 }}
      onLanguageChange={vi.fn()}
      git={props.git ?? NO_GIT}
    />,
  );
}

describe("StatusBar", () => {
  beforeEach(() => {
    useMarkerStore.setState({ errors: 0, warnings: 0 });
    useAIStore.setState({ isLoading: false });
  });
  afterEach(cleanup);

  it("不是仓库时显示“无 Git 仓库”", () => {
    renderBar({ git: NO_GIT });
    expect(screen.getByText("无 Git 仓库")).toBeTruthy();
  });

  it("仓库里显示分支名与改动数", () => {
    renderBar({ git: CHANGED });
    expect(screen.getByText("main")).toBeTruthy();
    expect(screen.getByText("3 处改动")).toBeTruthy();
    expect(screen.queryByText("无 Git 仓库")).toBeNull();
  });

  it("没有改动时不显示改动数", () => {
    renderBar({ git: summarizeGit("main", []) });
    expect(screen.queryByText(/处改动/)).toBeNull();
  });

  it("有诊断时显示错误数与警告数，没有时不显示", () => {
    const { unmount } = renderBar();
    expect(screen.queryByTestId("status-errors")).toBeNull();
    expect(screen.queryByTestId("status-warnings")).toBeNull();
    unmount();
    useMarkerStore.setState({ errors: 2, warnings: 1 });
    renderBar();
    expect(screen.getByTestId("status-errors").textContent).toBe("2");
    expect(screen.getByTestId("status-warnings").textContent).toBe("1");
  });

  it("显示光标位置、编码、语言", () => {
    renderBar();
    expect(screen.getByText("行 10，列 5")).toBeTruthy();
    expect(screen.getByText("UTF-8")).toBeTruthy();
    expect(screen.getByText("TypeScript")).toBeTruthy();
  });

  it("缩放为 100% 时不显示，其他值才显示", () => {
    const { unmount } = renderBar({ zoomPercent: 100 });
    expect(screen.queryByText("100%")).toBeNull();
    unmount();
    renderBar({ zoomPercent: 125 });
    expect(screen.getByText("125%")).toBeTruthy();
  });

  it("AI 生成中时给出提示", () => {
    const { unmount } = renderBar();
    expect(screen.queryByText("AI 生成中")).toBeNull();
    unmount();
    useAIStore.setState({ isLoading: true });
    renderBar();
    expect(screen.getByText("AI 生成中")).toBeTruthy();
  });

  it("没有任何图标字形", () => {
    useMarkerStore.setState({ errors: 2, warnings: 1 });
    const { container } = renderBar({ git: CHANGED, zoomPercent: 125 });
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("保留 status-bar 测试标识", () => {
    renderBar();
    expect(screen.getByTestId("status-bar").classList.contains("statusbar")).toBe(true);
  });
});
