/**
 * 执行前的确认：出现在对话流里那次调用的位置。写文件显示改动，命令显示命令本身。
 * 这是写盘和执行命令之前唯一的关口：界面上不能有别的入口绕过它。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToolBlock } from "../../../renderer/components/AIPanel/ToolBlock";
import { ToolTrail } from "../../../renderer/components/AIPanel/ToolTrail";
import { FOCUS_AI_INPUT_EVENT } from "../../../renderer/components/AIPanel/newConversation";
import { useFileStore, type ToolCallStatus } from "../../../renderer/stores";
import { iconGlyphs } from "../styles/css-helpers";

const service = vi.hoisted(() => ({ getCheckpoints: vi.fn(() => [] as unknown[]) }));
vi.mock("../../../renderer/services/agentToolService", () => ({ agentToolService: service }));

const fs = { readFile: vi.fn(), exists: vi.fn(), writeFile: vi.fn() };
const onAllow = vi.fn();
const onReject = vi.fn();
const confirm = { callId: "t1", onAllow, onReject };

type Props = Partial<React.ComponentProps<typeof ToolBlock>>;
const write = (extra: Props = {}): React.ReactElement => (
  <ToolBlock
    id="t1"
    name="workspace_writeFile"
    args={{ path: "src/a.ts", content: "a\nB\nc\n" }}
    status="pending"
    confirm={confirm}
    {...extra}
  />
);
const command = (args: Record<string, unknown>, extra: Props = {}): React.ReactElement => (
  <ToolBlock
    id="t1"
    name="terminal_execute"
    args={args}
    status="pending"
    confirm={confirm}
    {...extra}
  />
);
const card = (name: string): Promise<HTMLElement> => screen.findByRole("group", { name });

beforeEach(() => {
  fs.readFile.mockReset().mockResolvedValue({ success: true, data: "a\nb\nc\n" });
  fs.exists.mockReset().mockResolvedValue({ success: true, data: false });
  fs.writeFile.mockReset();
  onAllow.mockReset();
  onReject.mockReset();
  service.getCheckpoints.mockReturnValue([]);
  vi.stubGlobal("mindcode", { fs });
  useFileStore.setState({ workspaceRoot: "/ws/task-board" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("写文件前的确认", () => {
  it("写清楚改哪个文件、改了多少，直接显示差异，不显示 JSON", async () => {
    render(write());
    const root = await card("请求写入文件");
    expect(root.textContent).toContain("a.ts");
    expect(root.textContent).toContain("src");
    expect(root.querySelector(".diff-stat")?.textContent).toBe("+1-1");
    expect([...root.querySelectorAll(".diff-text")].map((el) => el.textContent)).toEqual([
      "a",
      "b",
      "B",
      "c",
    ]);
    expect(root.textContent).not.toMatch(/[{}]|\\n|"path"/);
    expect(iconGlyphs(root.textContent ?? "")).toEqual([]);
  });

  it("两个按钮各自回调；允许是主按钮", async () => {
    render(write());
    await card("请求写入文件");
    const allow = screen.getByRole("button", { name: "允许写入" });
    expect(allow.classList.contains("mc-button--primary")).toBe(true);
    fireEvent.click(allow);
    fireEvent.click(screen.getByRole("button", { name: "拒绝" }));
    expect(onAllow).toHaveBeenCalledTimes(1);
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(fs.writeFile).not.toHaveBeenCalled();
  });

  it("文件不存在时说明是新建；写一个空文件也要能确认", async () => {
    fs.readFile.mockResolvedValue({ success: false, error: "ENOENT" });
    render(write());
    expect((await card("请求创建文件")).textContent).toContain("新文件 · 3 行");
    cleanup();
    render(write({ args: { path: "pkg/__init__.py", content: "" } }));
    expect((await card("请求创建文件")).textContent).toContain("空文件");
  });

  it("文件在但读不出来时照实说明，不冒充新文件", async () => {
    fs.readFile.mockResolvedValue({ success: false, error: "EACCES" });
    fs.exists.mockResolvedValue({ success: true, data: true });
    render(write());
    const root = await card("请求写入文件");
    expect(root.textContent).toContain("读不到现在的内容，没法显示差异");
    expect(root.querySelector(".diff-view")).toBeNull();
  });

  it("以确认时磁盘上的内容为准：写完之后差异不变，也不再去读（那时读到的已经是新内容）", async () => {
    const { container, rerender } = render(write());
    await card("请求写入文件");
    fs.readFile.mockResolvedValue({ success: true, data: "a\nB\nc\n" });
    rerender(write({ confirm: undefined, status: "running" }));
    expect(screen.getByText("正在写入…")).toBeTruthy();
    rerender(write({ confirm: undefined, status: "success" }));
    expect(screen.getByText("已应用")).toBeTruthy();
    expect(container.querySelector(".diff-stat")?.textContent).toBe("+1-1");
    expect(fs.readFile).toHaveBeenCalledTimes(1);
  });

  it("还没轮到确认的写入只是一行“等待确认”，没有任何能写盘的按钮；轮到时才读文件", async () => {
    const { rerender } = render(write({ confirm: undefined }));
    expect(screen.getByText("等待确认")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(fs.readFile).not.toHaveBeenCalled();
    rerender(write());
    await card("请求写入文件");
    expect(fs.readFile).toHaveBeenCalledWith("/ws/task-board/src/a.ts");
  });

  it("模型给的参数不完整时也有地方拒绝，不会一直卡着", async () => {
    render(write({ args: { content: "x" } }));
    expect(await card("请求执行：写入文件")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "拒绝" }));
    expect(onReject).toHaveBeenCalledTimes(1);
  });
});

describe("执行命令前的确认", () => {
  it("显示工作目录和命令本身，长命令折行不截断", async () => {
    const line = `node scripts/check.js ${"--flag ".repeat(30)}--last`;
    render(command({ command: line }));
    const root = await card("请求运行命令");
    expect(root.querySelector(".tool-confirm-cwd")?.textContent).toBe("在 task-board 中运行");
    expect(root.querySelector(".tool-confirm-command")?.textContent).toBe(`$ ${line}`);
    expect(screen.getByRole("button", { name: "运行命令" })).toBeTruthy();
  });

  it("指定了别的目录时写出那个目录", async () => {
    render(command({ command: "npm test", cwd: "packages/core" }));
    const root = await card("请求运行命令");
    expect(root.querySelector(".tool-confirm-cwd")?.textContent).toBe("在 packages/core 中运行");
  });
});

describe("确认卡片与键盘", () => {
  const Panel: React.FC<{ asking: boolean }> = ({ asking }) => (
    <div>
      {command({ command: "ls" }, asking ? {} : { confirm: undefined, status: "running" })}
      <textarea aria-label="输入" />
    </div>
  );

  it("出现时不移动焦点：正在打字的人按下空格或回车不会碰到按钮", async () => {
    const { rerender } = render(<Panel asking={false} />);
    const input = screen.getByLabelText("输入");
    input.focus();
    rerender(<Panel asking />);
    await card("请求运行命令");
    expect(document.activeElement).toBe(input);
  });

  it("焦点在卡片上时 Esc 是拒绝这一次，按键不再往外传；输入框里的 Esc 不归它管", async () => {
    render(<Panel asking />);
    await card("请求运行命令");
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    fireEvent.keyDown(screen.getByRole("button", { name: "运行命令" }), { key: "Escape" });
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByLabelText("输入"), { key: "Escape" });
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(outer).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", outer);
  });

  it("从卡片上做完决定后，焦点回到输入框", async () => {
    const focusInput = vi.fn();
    window.addEventListener(FOCUS_AI_INPUT_EVENT, focusInput);
    const { rerender } = render(<Panel asking />);
    await card("请求运行命令");
    screen.getByRole("button", { name: "运行命令" }).focus();
    rerender(<Panel asking={false} />);
    await waitFor(() => expect(focusInput).toHaveBeenCalledTimes(1));
    window.removeEventListener(FOCUS_AI_INPUT_EVENT, focusInput);
  });
});

describe("步骤收起时的确认", () => {
  it("等待确认的那一步一定看得见，哪怕同一轮里它后面还有别的调用", async () => {
    const call = (id: string, name: string, args: object, status: ToolCallStatus["status"]) =>
      ({ id, name, args, status }) as ToolCallStatus;
    const calls = [
      call("r1", "workspace_readFile", { path: "a.ts" }, "success"),
      call("r2", "workspace_readFile", { path: "b.ts" }, "success"),
      call("t1", "terminal_execute", { command: "npm test" }, "pending"),
      call("r3", "workspace_readFile", { path: "c.ts" }, "pending"),
    ];
    render(<ToolTrail calls={calls} active confirm={confirm} />);
    expect(await card("请求运行命令")).toBeTruthy();
  });
});

describe("拒绝与停止之后", () => {
  it("写成“已拒绝”“已停止”，不当成报错", () => {
    const { container, rerender } = render(
      write({ confirm: undefined, status: "failed", error: "用户取消" }),
    );
    expect(screen.getByText("已拒绝")).toBeTruthy();
    expect(container.querySelector(".tool-block-error")).toBeNull();
    rerender(command({ command: "ls" }, { confirm: undefined, status: "failed", error: "已停止" }));
    expect(screen.getByText("已停止")).toBeTruthy();
    expect(container.querySelector(".tool-status--failed")).toBeNull();
  });
});
