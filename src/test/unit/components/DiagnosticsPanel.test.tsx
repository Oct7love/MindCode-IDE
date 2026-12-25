import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DiagnosticsPanel } from "../../../renderer/components/LSP/DiagnosticsPanel";
import { useMarkerStore, type Problem } from "../../../renderer/stores/useMarkerStore";
import { iconGlyphs } from "../styles/css-helpers";

const PROBLEMS: Problem[] = [
  { file: "/ws/src/index.ts", severity: "error", message: "类型不匹配", line: 4, column: 3 },
  { file: "/ws/src/index.ts", severity: "warning", message: "变量未使用", line: 9, column: 7 },
  { file: "/ws/src/utils/greet.ts", severity: "info", message: "可以简化", line: 2, column: 1 },
];

describe("DiagnosticsPanel", () => {
  beforeEach(() => useMarkerStore.getState().setProblems([]));
  afterEach(cleanup);

  it("没有诊断时显示“没有发现问题”", () => {
    render(<DiagnosticsPanel />);
    expect(screen.getByText("没有发现问题")).toBeTruthy();
  });

  it("按文件分组列出编辑器里的真实诊断，带行列号和计数", () => {
    useMarkerStore.getState().setProblems(PROBLEMS);
    const { container } = render(<DiagnosticsPanel />);
    expect(screen.queryByText("没有发现问题")).toBeNull();
    const groups = [...container.querySelectorAll(".diagnostics-file-group")];
    expect(groups.map((g) => g.querySelector(".file-name")?.textContent)).toEqual([
      "index.ts",
      "greet.ts",
    ]);
    expect(groups.map((g) => g.querySelector(".file-count")?.textContent)).toEqual(["2", "1"]);
    expect(screen.getByText("类型不匹配")).toBeTruthy();
    expect(screen.getByText("第 4 行，第 3 列")).toBeTruthy();
    expect(screen.getByTestId("diagnostics-errors").textContent).toBe("1");
    expect(screen.getByTestId("diagnostics-warnings").textContent).toBe("1");
  });

  it("目录相对工作区显示；不在工作区里的文件显示完整目录", () => {
    useMarkerStore.getState().setProblems([
      ...PROBLEMS,
      {
        file: "/elsewhere/lib/x.ts",
        severity: "error",
        message: "别处的错误",
        line: 1,
        column: 1,
      },
    ]);
    const { container } = render(<DiagnosticsPanel workspaceRoot="/ws" />);
    expect([...container.querySelectorAll(".file-dir")].map((e) => e.textContent)).toEqual([
      "src",
      "src/utils",
      "/elsewhere/lib",
    ]);
  });

  it("筛选按钮用公共的 .mc-filter，当前项有 aria-pressed", () => {
    render(<DiagnosticsPanel />);
    const all = screen.getByRole("button", { name: "全部" });
    expect(all.classList.contains("mc-filter")).toBe(true);
    expect(all.getAttribute("aria-pressed")).toBe("true");
  });

  it("没有第二层标题：页签栏已经写了“问题”", () => {
    useMarkerStore.getState().setProblems(PROBLEMS);
    const { container } = render(<DiagnosticsPanel />);
    expect(container.querySelector(".diagnostics-title")).toBeNull();
  });

  it("筛选“错误”后只剩错误", () => {
    useMarkerStore.getState().setProblems(PROBLEMS);
    render(<DiagnosticsPanel />);
    fireEvent.click(screen.getByRole("button", { name: "错误" }));
    expect(screen.getByText("类型不匹配")).toBeTruthy();
    expect(screen.queryByText("变量未使用")).toBeNull();
    expect(screen.queryByText("可以简化")).toBeNull();
  });

  it("筛选后没有匹配项时说明是筛选的结果，而不是说没有问题", () => {
    useMarkerStore.getState().setProblems([PROBLEMS[0]]);
    render(<DiagnosticsPanel />);
    fireEvent.click(screen.getByRole("button", { name: "警告" }));
    expect(screen.queryByText("没有发现问题")).toBeNull();
    expect(screen.getByText("没有符合筛选条件的问题")).toBeTruthy();
  });

  it("点击一条诊断，带着文件和行列号回调", () => {
    useMarkerStore.getState().setProblems(PROBLEMS);
    const onJump = vi.fn();
    render(<DiagnosticsPanel onJumpToLocation={onJump} />);
    fireEvent.click(screen.getByText("变量未使用"));
    expect(onJump).toHaveBeenCalledWith("/ws/src/index.ts", 9, 7);
  });

  it("点击文件行可以折叠和展开", () => {
    useMarkerStore.getState().setProblems(PROBLEMS);
    render(<DiagnosticsPanel />);
    const header = screen.getByRole("button", { name: /index\.ts/ });
    expect(header.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(header);
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("类型不匹配")).toBeNull();
    expect(screen.getByText("可以简化")).toBeTruthy();
  });

  it("没有图标字形", () => {
    useMarkerStore.getState().setProblems(PROBLEMS);
    const { container } = render(<DiagnosticsPanel />);
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });
});
