/**
 * 调试面板：中文文案、没有图标字形；没有会话时每个页签只有一处空状态；
 * 启动、单步、停止、断点的停用与删除、控制台求值仍然走 window.mindcode.debug。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { iconGlyphs } from "../styles/css-helpers";
import { DebugPanel } from "../../../renderer/components/Debugger/DebugPanel";
import { VariablesView } from "../../../renderer/components/Debugger/VariablesView";
import { CallStackView } from "../../../renderer/components/Debugger/CallStackView";
import { BreakpointsView } from "../../../renderer/components/Debugger/BreakpointsView";

const debug = {
  listSessions: vi.fn(),
  getBreakpoints: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  continue: vi.fn(),
  pause: vi.fn(),
  stepOver: vi.fn(),
  stepInto: vi.fn(),
  stepOut: vi.fn(),
  restart: vi.fn(),
  toggleBreakpoint: vi.fn(),
  removeBreakpoint: vi.fn(),
  evaluate: vi.fn(),
};

const PAUSED = { id: "s1", language: "node", state: "paused", config: {}, threadId: 1 };

beforeEach(() => {
  for (const fn of Object.values(debug)) fn.mockReset().mockResolvedValue({ success: true });
  debug.listSessions.mockResolvedValue({ success: true, sessions: [] });
  debug.getBreakpoints.mockResolvedValue({ success: true, breakpoints: [] });
  vi.stubGlobal("mindcode", { debug });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderPanel(): Promise<HTMLElement> {
  const { container } = render(<DebugPanel />);
  await waitFor(() => expect(debug.getBreakpoints).toHaveBeenCalled());
  await waitFor(() => expect(debug.listSessions).toHaveBeenCalled());
  return container;
}

describe("DebugPanel：没有调试会话", () => {
  it("四个页签是中文，面板里没有英文标题和图标字形", async () => {
    const container = await renderPanel();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "变量",
      "调用栈",
      "断点",
      "控制台",
    ]);
    const text = container.textContent ?? "";
    for (const english of [
      "Variables",
      "Call Stack",
      "Breakpoints",
      "Console",
      "No active",
      "Start",
    ]) {
      expect(text).not.toContain(english);
    }
    expect(iconGlyphs(text)).toEqual([]);
  });

  it("只有一处空状态，“开始调试”是面板里唯一的主按钮，点击后启动调试", async () => {
    const container = await renderPanel();
    expect(screen.getByText("没有正在进行的调试")).toBeTruthy();
    expect(screen.queryByText("当前作用域没有变量")).toBeNull();
    const start = screen.getByRole("button", { name: "开始调试" });
    expect([...container.querySelectorAll(".mc-button--primary")]).toEqual([start]);
    fireEvent.click(start);
    await waitFor(() =>
      expect(debug.start).toHaveBeenCalledWith(
        expect.objectContaining({ type: "node", request: "launch" }),
      ),
    );
  });

  it("工具行的“启动”是次级按钮，同样启动调试", async () => {
    await renderPanel();
    const start = screen.getByRole("button", { name: "启动" });
    expect(start.classList.contains("mc-button")).toBe(true);
    expect(start.classList.contains("mc-button--primary")).toBe(false);
    fireEvent.click(start);
    await waitFor(() => expect(debug.start).toHaveBeenCalledTimes(1));
  });

  it("启动失败时说明原因，再次启动成功后说明消失", async () => {
    debug.start.mockResolvedValueOnce({ success: false, error: "请先打开工作区后再启动调试" });
    await renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "启动" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("启动失败：请先打开工作区后再启动调试");
    fireEvent.click(screen.getByRole("button", { name: "启动" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("启动请求被拒绝时同样说明原因", async () => {
    debug.start.mockRejectedValueOnce(new Error("IPC 通道已关闭"));
    await renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "开始调试" }));
    expect((await screen.findByRole("alert")).textContent).toBe("启动失败：IPC 通道已关闭");
  });

  it("启动过程中两个启动按钮都不可用，结束后恢复", async () => {
    let finish: (value: { success: boolean }) => void = () => {};
    debug.start.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await renderPanel();
    const toolbarStart = screen.getByRole("button", { name: "启动" }) as HTMLButtonElement;
    const emptyStart = screen.getByRole("button", { name: "开始调试" }) as HTMLButtonElement;
    fireEvent.click(emptyStart);
    await waitFor(() => expect(toolbarStart.disabled).toBe(true));
    expect(emptyStart.disabled).toBe(true);
    expect(emptyStart.textContent).toBe("正在启动…");
    finish({ success: false });
    await waitFor(() => expect(toolbarStart.disabled).toBe(false));
    expect(emptyStart.textContent).toBe("开始调试");
    expect(debug.start).toHaveBeenCalledTimes(1);
  });

  it("“调用栈”页签同样只显示会话空状态；“断点”页签显示自己的空状态", async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole("tab", { name: "调用栈" }));
    expect(screen.getByText("没有正在进行的调试")).toBeTruthy();
    expect(screen.queryByText("没有调用栈")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "断点" }));
    expect(screen.getByText("还没有断点")).toBeTruthy();
    expect(screen.queryByText("没有正在进行的调试")).toBeNull();
  });

  it("“控制台”页签的输入框停用并说明原因", async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole("tab", { name: "控制台" }));
    const input = screen.getByPlaceholderText("开始调试后可用") as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(screen.queryByText("没有正在进行的调试")).toBeNull();
  });

  it("“刷新”重新读取会话与断点", async () => {
    await renderPanel();
    const sessionsBefore = debug.listSessions.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    await waitFor(() => expect(debug.getBreakpoints).toHaveBeenCalledTimes(2));
    expect(debug.listSessions.mock.calls.length).toBeGreaterThan(sessionsBefore);
  });

  it("有会话时“刷新”仍然在工具行里", async () => {
    debug.listSessions.mockResolvedValue({ success: true, sessions: [PAUSED] });
    await renderPanel();
    await screen.findByRole("button", { name: "继续" });
    fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    await waitFor(() => expect(debug.getBreakpoints).toHaveBeenCalledTimes(2));
  });
});

describe("DebugPanel：有调试会话", () => {
  beforeEach(() => {
    debug.listSessions.mockResolvedValue({ success: true, sessions: [PAUSED] });
  });

  it("暂停时可以继续、单步、重启、停止，状态用中文", async () => {
    const container = await renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "继续" }));
    fireEvent.click(screen.getByRole("button", { name: "单步跳过" }));
    fireEvent.click(screen.getByRole("button", { name: "单步进入" }));
    fireEvent.click(screen.getByRole("button", { name: "单步跳出" }));
    fireEvent.click(screen.getByRole("button", { name: "重启" }));
    await waitFor(() => expect(debug.restart).toHaveBeenCalledWith("s1"));
    expect(debug.continue).toHaveBeenCalledWith("s1");
    expect(debug.stepOver).toHaveBeenCalledWith("s1");
    expect(debug.stepInto).toHaveBeenCalledWith("s1");
    expect(debug.stepOut).toHaveBeenCalledWith("s1");
    expect(screen.getByText("已暂停")).toBeTruthy();
    expect(container.textContent).not.toContain("paused");
    expect(screen.queryByRole("button", { name: "启动" })).toBeNull();
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "停止" }));
    await waitFor(() => expect(debug.stop).toHaveBeenCalledWith("s1"));
  });

  it("各页签显示自己的空状态，不再显示会话空状态", async () => {
    await renderPanel();
    expect(await screen.findByText("当前作用域没有变量")).toBeTruthy();
    expect(screen.queryByText("没有正在进行的调试")).toBeNull();
    expect(screen.queryByRole("button", { name: "开始调试" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "调用栈" }));
    expect(screen.getByText("没有调用栈")).toBeTruthy();
  });

  it("运行中显示“暂停”，单步按钮不可用", async () => {
    debug.listSessions.mockResolvedValue({
      success: true,
      sessions: [{ ...PAUSED, state: "running" }],
    });
    await renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "暂停" }));
    await waitFor(() => expect(debug.pause).toHaveBeenCalledWith("s1"));
    expect((screen.getByRole("button", { name: "单步跳过" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("运行中")).toBeTruthy();
  });

  it("控制台：按 Enter 求值并显示结果，可以清空", async () => {
    debug.evaluate.mockResolvedValue({ success: true, result: { value: "2" } });
    await renderPanel();
    await screen.findByRole("button", { name: "继续" });
    fireEvent.click(screen.getByRole("tab", { name: "控制台" }));
    const input = screen.getByPlaceholderText("输入表达式求值");
    fireEvent.change(input, { target: { value: "1 + 1" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("2")).toBeTruthy();
    expect(debug.evaluate).toHaveBeenCalledWith("1 + 1");
    fireEvent.click(screen.getByRole("button", { name: "清空控制台" }));
    expect(screen.queryByText("1 + 1")).toBeNull();
  });

  it("控制台：求值失败时把原因显示成一条错误", async () => {
    debug.evaluate.mockResolvedValue({ success: false, error: "没有暂停的线程" });
    await renderPanel();
    await screen.findByRole("button", { name: "继续" });
    fireEvent.click(screen.getByRole("tab", { name: "控制台" }));
    const input = screen.getByPlaceholderText("输入表达式求值");
    fireEvent.change(input, { target: { value: "x" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const reason = await screen.findByText("没有暂停的线程");
    expect(reason.closest(".debug-console-entry")?.classList.contains("is-error")).toBe(true);
  });

  it("控制台：输入法选字时的回车不触发求值", async () => {
    await renderPanel();
    await screen.findByRole("button", { name: "继续" });
    fireEvent.click(screen.getByRole("tab", { name: "控制台" }));
    const input = screen.getByPlaceholderText("输入表达式求值");
    fireEvent.change(input, { target: { value: "bianliang" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true, keyCode: 229 });
    expect(debug.evaluate).not.toHaveBeenCalled();
    expect((input as HTMLInputElement).value).toBe("bianliang");
  });
});

describe("DebugPanel：断点", () => {
  it("列出断点并在页签上显示数量；可以停用和删除", async () => {
    debug.getBreakpoints.mockResolvedValue({
      success: true,
      breakpoints: [
        { id: 7, verified: true, line: 12, source: { path: "/w/src/app.ts" } },
        { verified: false, line: 3, source: { path: "/w/src/b.ts" } },
      ],
    });
    const container = await renderPanel();
    const tab = await screen.findByRole("tab", { name: /断点/ });
    await waitFor(() => expect(tab.textContent).toBe("断点2"));
    fireEvent.click(tab);
    expect(screen.getByText("app.ts")).toBeTruthy();
    expect(screen.getByText(":12")).toBeTruthy();
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
    fireEvent.click(screen.getByRole("checkbox", { name: "启用断点 app.ts:12" }));
    await waitFor(() => expect(debug.toggleBreakpoint).toHaveBeenCalledWith("/w/src/app.ts", 12));
    fireEvent.click(screen.getByRole("button", { name: "删除断点 app.ts:12" }));
    await waitFor(() => expect(debug.removeBreakpoint).toHaveBeenCalledWith("7"));
  });
});

describe("调试视图", () => {
  it("断点的条件、命中次数、日志用中文标签", () => {
    render(
      <BreakpointsView
        breakpoints={[
          {
            id: "1",
            file: "/w/a.ts",
            line: 4,
            enabled: true,
            verified: true,
            condition: "x > 1",
            hitCondition: "3",
            logMessage: "到这里了",
          },
        ]}
        onToggle={() => {}}
        onRemove={() => {}}
      />,
    );
    expect(screen.getByText("条件：x > 1")).toBeTruthy();
    expect(screen.getByText("命中次数：3")).toBeTruthy();
    expect(screen.getByText("日志：到这里了")).toBeTruthy();
  });

  it("变量树的展开箭头不是字形，点击后显示子项", () => {
    const { container } = render(
      <VariablesView
        variables={[
          {
            name: "user",
            value: "Object",
            type: "object",
            variablesReference: 1,
            children: [{ name: "id", value: "1", type: "number", variablesReference: 0 }],
          },
        ]}
      />,
    );
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
    expect(container.textContent).not.toContain("•");
    expect(screen.queryByText("id")).toBeNull();
    fireEvent.click(screen.getByText("user"));
    expect(screen.getByText("id")).toBeTruthy();
  });

  it("调用栈的位置写成“行 N，列 N”，点击回调带上该帧", () => {
    const onFrameClick = vi.fn();
    const frame = { id: 1, name: "main", file: "/w/a.ts", line: 3, column: 5 };
    render(<CallStackView frames={[frame]} onFrameClick={onFrameClick} />);
    expect(screen.getByText("行 3，列 5")).toBeTruthy();
    fireEvent.click(screen.getByText("main"));
    expect(onFrameClick).toHaveBeenCalledWith(frame);
  });
});
