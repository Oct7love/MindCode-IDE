import { createRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Terminal, type TerminalHandle } from "../../../renderer/components/Terminal";

describe("Terminal", () => {
  afterEach(cleanup);

  it("没有自己的标题栏，初始没有欢迎语", () => {
    const { container } = render(<Terminal workspacePath={null} isVisible />);
    expect(container.querySelector(".terminal-header")).toBeNull();
    expect(container.querySelector(".terminal-tabs")).toBeNull();
    expect(container.textContent).not.toContain("MindCode Terminal");
    expect(container.querySelector(".terminal-input")).toBeTruthy();
  });

  it("输入法选字时的回车不执行命令", () => {
    const { container } = render(<Terminal workspacePath="/ws" isVisible />);
    const input = container.querySelector<HTMLInputElement>(".terminal-input")!;
    fireEvent.change(input, { target: { value: "pwd" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(container.querySelectorAll(".terminal-line")).toHaveLength(0);
    expect(input.value).toBe("pwd");
  });

  it("clear() 清掉输出", () => {
    const ref = createRef<TerminalHandle>();
    const { container } = render(<Terminal ref={ref} workspacePath="/ws" isVisible />);
    const input = container.querySelector<HTMLInputElement>(".terminal-input");
    if (!input) throw new Error("没有找到终端输入框");
    // pwd 是内置命令，不经过主进程，直接输出当前目录
    fireEvent.change(input, { target: { value: "pwd" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const lines = [...container.querySelectorAll(".terminal-line")].map((l) => l.textContent);
    expect(lines).toEqual(["$ pwd", "/ws"]);

    (document.activeElement as HTMLElement | null)?.blur();
    act(() => ref.current?.clear());
    expect(container.querySelectorAll(".terminal-line")).toHaveLength(0);
    // 清空后可以直接继续输入，不用再点一下终端
    expect(document.activeElement).toBe(input);
  });
});
