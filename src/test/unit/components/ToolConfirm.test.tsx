/**
 * 执行前的确认：出现在对话流里那次调用的位置。写文件显示改动，命令显示命令本身。
 * 这是写盘和执行命令之前唯一的关口：界面上不能有别的入口绕过它。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type * as RealService from "../../../renderer/services/agentToolService";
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
/** 卡片刚出现的一小会儿不接受点击；测试里等它过去 */
const settle = (): void => void vi.advanceTimersByTime(1000);
const card = async (name: string): Promise<HTMLElement> => {
  const found = await screen.findByRole("group", { name });
  settle();
  return found;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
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
  vi.useRealTimers();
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
    const allow = screen.getByRole("button", { name: "写入文件" });
    expect(allow.classList.contains("mc-button--primary")).toBe(true);
    fireEvent.click(allow);
    await waitFor(() => expect(onAllow).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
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

  it("文件在但读不出来时照实说明，不冒充新文件；要写入的内容仍然全部列出来", async () => {
    fs.readFile.mockResolvedValue({ success: false, error: "EACCES" });
    fs.exists.mockResolvedValue({ success: true, data: true });
    render(write());
    const root = await card("请求写入文件");
    expect(root.textContent).toContain("读不到现在的内容");
    expect(root.querySelector(".diff-stat")).toBeNull();
    const shown = [...root.querySelectorAll(".diff-text")].map((el) => el.textContent);
    expect(shown).toEqual(["a", "B", "c"]);
  });

  it("以确认时磁盘上的内容为准：写完之后差异不变，也不再去读（那时读到的已经是新内容）", async () => {
    const { container, rerender } = render(write());
    await card("请求写入文件");
    fs.readFile.mockResolvedValue({ success: true, data: "a\nB\nc\n" });
    rerender(write({ confirm: undefined, status: "running" }));
    expect(screen.getByText("正在写入…")).toBeTruthy();
    rerender(write({ confirm: undefined, status: "success" }));
    expect(screen.getByText("已写入工作区（待审阅）")).toBeTruthy();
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

  it("文件名和改动里看不见的字符也写出来", async () => {
    fs.readFile.mockResolvedValue({ success: true, data: "" });
    render(write({ args: { path: "src/a\u202Ets.exe", content: "if (admin\u200B) run();" } }));
    const root = await card("请求写入文件");
    expect(root.querySelector(".tool-confirm-file-name")?.textContent).toBe("a\\u{202E}ts.exe");
    expect(root.querySelector(".diff-text")?.textContent).toBe("if (admin\\u{200B}) run();");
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
    expect(root.querySelector(".tool-confirm-cwd")?.textContent).toBe("在项目根目录中运行");
    expect(root.querySelector(".tool-confirm-command")?.textContent).toBe(`$ ${line}`);
    expect(screen.getByRole("button", { name: "运行命令" })).toBeTruthy();
  });

  it("看不见的控制字符和改变显示方向的字符要写出来：看到的必须就是会执行的", async () => {
    render(command({ command: "echo ok\u202E # txt.exe\u200B\nrm x" }));
    const root = await card("请求运行命令");
    expect(root.querySelector(".tool-confirm-command")?.textContent).toBe(
      "$ echo ok\\u{202E} # txt.exe\\u{200B}\nrm x",
    );
  });

  it.each([
    ["工作区里的目录写相对路径", "packages/core", "packages/core"],
    ["绝对路径但在工作区里", "/ws/task-board/packages/core/", "packages/core"],
    ["根目录不能写成工作区", "/", "/"],
    ["绕出工作区的相对路径写出完整路径", "../../etc", "/ws/task-board/../../etc"],
    ["多余的斜杠和点不影响", "/ws/task-board//packages/./core", "packages/core"],
    ["看着在工作区里、其实绕出去了", "/ws/task-board/../other", "/ws/task-board/../other"],
    ["名字只是开头相同的另一个目录", "/ws/task-board-old", "/ws/task-board-old"],
    ["相对路径里的反斜杠按执行时的规则换成斜杠", "a\\b", "a/b"],
    ["绝对路径里的反斜杠是文件名的一部分，要看得见", "/ws/task-board/a\\b", "a\\b"],
    ["藏着看不见的字符", "src\u200B", "src\\u{200B}"],
  ])("工作目录如实显示：%s", async (_name, cwd, shown) => {
    render(command({ command: "npm test", cwd }));
    const root = await card("请求运行命令");
    expect(root.querySelector(".tool-confirm-cwd")?.textContent).toBe(`在 ${shown} 中运行`);
  });

  it("根目录不写成文件夹的名字：根目录 app 和它里面的 app 要分得开", async () => {
    useFileStore.setState({ workspaceRoot: "/ws/app" });
    const where = async (cwd: string): Promise<(string | null | undefined)[]> => {
      cleanup();
      render(command({ command: "ls", cwd }));
      const line = (await card("请求运行命令")).querySelector(".tool-confirm-cwd");
      return [line?.textContent, line?.getAttribute("title")];
    };
    expect(await where("./")).toEqual(["在项目根目录中运行", "/ws/app/./"]);
    expect(await where("/ws/app")).toEqual(["在项目根目录中运行", "/ws/app"]);
    expect(await where("app")).toEqual(["在 app 中运行", "/ws/app/app"]);
  });
});

describe("卡片上写的目录就是执行时用的目录", () => {
  it.each([
    "packages/core",
    "../x",
    "a\\b",
    "/ws/task-board/a\\b",
    "/ws/task-board/./src",
    "/",
    ".",
  ])("%s", async (cwd) => {
    const { agentToolService: real } = await vi.importActual<typeof RealService>(
      "../../../renderer/services/agentToolService",
    );
    const execute = vi.fn(async () => ({ success: true }));
    vi.stubGlobal("mindcode", {
      terminal: { execute },
      fs: { exists: async () => ({ success: true, data: true }) },
    });
    real.setContext({ workspaceRoot: "/ws/task-board", getActiveFile: () => null });
    await real.execute("terminal_execute", { command: "ls", cwd });
    const used = String((execute.mock.calls[0] as unknown[])[1]);

    render(command({ command: "ls", cwd }));
    const text = (await card("请求运行命令")).querySelector(".tool-confirm-cwd")?.textContent ?? "";
    const shown = text.replace(/^在 ?| ?中运行$/g, "");
    // 写成相对路径或项目根目录时，换回绝对路径必须和执行时的是同一个目录
    let absolute = `/ws/task-board/${shown}`;
    if (shown === "项目根目录") absolute = "/ws/task-board";
    else if (shown.startsWith("/")) absolute = shown;
    const tidy = (path: string): string =>
      `/${path
        .split("/")
        .filter((part) => part && part !== ".")
        .join("/")}`;
    expect(tidy(absolute)).toBe(tidy(used));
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

  it("用键盘做完决定后焦点交给输入框，而且在卡片消失之前就交出去", async () => {
    const order: string[] = [];
    const focusInput = (): void => void order.push("focus input");
    onAllow.mockImplementation(() => order.push("allow"));
    window.addEventListener(FOCUS_AI_INPUT_EVENT, focusInput);
    render(<Panel asking />);
    await card("请求运行命令");
    const allow = screen.getByRole("button", { name: "运行命令" });
    allow.focus();
    fireEvent.click(allow);
    expect(order).toEqual(["focus input", "allow"]);
    window.removeEventListener(FOCUS_AI_INPUT_EVENT, focusInput);
  });

  it("用鼠标点按钮不拿走焦点：正在编辑器里打字的人点完可以接着打", async () => {
    const focusInput = vi.fn();
    window.addEventListener(FOCUS_AI_INPUT_EVENT, focusInput);
    render(<Panel asking />);
    await card("请求运行命令");
    const allow = screen.getByRole("button", { name: "运行命令" });
    // fireEvent 返回 false 表示默认行为（让按钮获得焦点）被拦下了
    expect(fireEvent.mouseDown(allow)).toBe(false);
    fireEvent.click(allow);
    expect(onAllow).toHaveBeenCalledTimes(1);
    expect(focusInput).not.toHaveBeenCalled();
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

  it("后面跟着写文件时也看得见：写文件另起一段，前一段不能因此收起", async () => {
    const step = (id: string, name: string, args: object, status = "success"): ToolCallStatus =>
      ({ id, name, args, status }) as ToolCallStatus;
    const calls = [
      step("r1", "workspace_readFile", { path: "a.ts" }),
      step("r2", "workspace_readFile", { path: "b.ts" }),
      step("t1", "terminal_execute", { command: "npm install zod" }, "pending"),
      step("w1", "workspace_writeFile", { path: "a.ts", content: "x" }, "pending"),
    ];
    render(<ToolTrail calls={calls} active confirm={confirm} />);
    expect(await card("请求运行命令")).toBeTruthy();
  });

  it("只有正在问的那一步能决定，排在后面的不能提前放行", async () => {
    const run = (id: string, line: string): ToolCallStatus =>
      ({
        id,
        name: "terminal_execute",
        args: { command: line },
        status: "pending",
      }) as ToolCallStatus;
    render(<ToolTrail calls={[run("t1", "ls"), run("t2", "rm x")]} active confirm={confirm} />);
    expect((await card("请求运行命令")).textContent).toContain("$ ls");
    expect(screen.getAllByRole("button", { name: "运行命令" })).toHaveLength(1);
  });
});

describe("看清楚了才能放行", () => {
  it("卡片刚出现时的点击不算：连点第一条命令，不会把同一位置上刚出现的下一条也放行", async () => {
    render(command({ command: "git push --force" }));
    await screen.findByRole("group", { name: "请求运行命令" });
    const allow = screen.getByRole("button", { name: "运行命令" });
    vi.advanceTimersByTime(450);
    fireEvent.click(allow);
    expect(onAllow).not.toHaveBeenCalled();
    settle();
    fireEvent.click(allow);
    expect(onAllow).toHaveBeenCalledTimes(1);
  });

  it("等待期间文件被改过：不放行，换成最新的差异再问一次", async () => {
    render(write());
    const root = await card("请求写入文件");
    expect(root.textContent).not.toContain("刚加的一行");
    fs.readFile.mockResolvedValue({ success: true, data: "a\nb\nc\n刚加的一行\n" });
    fireEvent.click(screen.getByRole("button", { name: "写入文件" }));
    expect(await screen.findByText("刚加的一行")).toBeTruthy();
    expect(screen.getByText(/刚刚被改过/)).toBeTruthy();
    expect(onAllow).not.toHaveBeenCalled();
    // 差异换过以后同样要留出看的时间
    fireEvent.click(screen.getByRole("button", { name: "写入文件" }));
    await Promise.resolve();
    expect(onAllow).not.toHaveBeenCalled();
    settle();
    fireEvent.click(screen.getByRole("button", { name: "写入文件" }));
    await waitFor(() => expect(onAllow).toHaveBeenCalledTimes(1));
  });

  it("核对期间卡片已经关掉（按了停止）：不再放行", async () => {
    const view = render(write());
    await card("请求写入文件");
    let answer: (value: unknown) => void = () => undefined;
    fs.readFile.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    fireEvent.click(screen.getByRole("button", { name: "写入文件" }));
    view.unmount();
    await act(async () => answer({ success: true, data: "a\nb\nc\n" }));
    expect(onAllow).not.toHaveBeenCalled();
  });
});

describe("读屏软件听到的", () => {
  it("步骤的名称里带上“已拒绝”“等待确认”这些状态", () => {
    render(command({ command: "ls" }, { confirm: undefined, status: "failed", error: "用户取消" }));
    render(command({ command: "ls" }, { confirm: undefined }));
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["终端 ls，已拒绝", "终端 ls，等待确认"]);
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
