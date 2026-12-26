import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CommandPalette, type Command } from "../../../renderer/components/CommandPalette";
import { rankFiles } from "../../../renderer/components/commandPalette/rankFiles";
import { iconGlyphs } from "../styles/css-helpers";

const FILES = [
  { name: "index.ts", path: "/ws/src/index.ts", relativePath: "src/index.ts" },
  { name: "greet.ts", path: "/ws/src/utils/greet.ts", relativePath: "src/utils/greet.ts" },
  { name: "README.md", path: "/ws/README.md", relativePath: "README.md" },
  { name: "app.css", path: "/ws/src/styles/app.css", relativePath: "src/styles/app.css" },
];

describe("rankFiles", () => {
  it("没有输入时按路径顺序返回，最多 limit 个", () => {
    expect(rankFiles(FILES, "", 2).map((f) => f.relativePath)).toEqual([
      "README.md",
      "src/index.ts",
    ]);
  });

  it("文件名开头匹配排在包含匹配之前，路径匹配更靠后", () => {
    const files = [
      { name: "utils.ts", path: "/ws/lib/utils.ts", relativePath: "lib/utils.ts" },
      { name: "my-utils.ts", path: "/ws/my-utils.ts", relativePath: "my-utils.ts" },
      { name: "index.ts", path: "/ws/utils/index.ts", relativePath: "utils/index.ts" },
    ];
    expect(rankFiles(files, "util", 10).map((f) => f.relativePath)).toEqual([
      "lib/utils.ts",
      "my-utils.ts",
      "utils/index.ts",
    ]);
  });

  it("不区分大小写；按字符顺序的模糊匹配也算；匹配不上的不返回", () => {
    expect(rankFiles(FILES, "READ", 10).map((f) => f.name)).toEqual(["README.md"]);
    expect(rankFiles(FILES, "sidx", 10).map((f) => f.name)).toEqual(["index.ts"]);
    expect(rankFiles(FILES, "zzz", 10)).toEqual([]);
  });
});

describe("CommandPalette", () => {
  const getAllFiles = vi.mocked(window.mindcode.fs.getAllFiles);
  const commands: Command[] = [
    { id: "file.save", label: "保存文件", keybinding: "Mod+S", handler: vi.fn() },
    { id: "ai.toggle", label: "打开/关闭 AI 面板", keybinding: "Mod+L", handler: vi.fn() },
    { id: "view.git", label: "显示源代码管理", handler: vi.fn() },
  ];

  beforeEach(() => {
    getAllFiles.mockReset().mockResolvedValue({ success: true, data: FILES });
    commands.forEach((c) => vi.mocked(c.handler).mockClear());
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(cleanup);

  it("关闭时不渲染", () => {
    const { container } = render(
      <CommandPalette isOpen={false} onClose={vi.fn()} commands={commands} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("命令模式：列出命令，快捷键按平台显示", () => {
    render(<CommandPalette isOpen onClose={vi.fn()} commands={commands} platform="mac" />);
    expect(screen.getByTestId("command-palette")).toBeTruthy();
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.querySelector(".command-palette-label")?.textContent)).toEqual([
      "保存文件",
      "打开/关闭 AI 面板",
      "显示源代码管理",
    ]);
    expect(options[0].querySelector(".mc-kbd")?.textContent).toBe("⌘S");
    expect(options[2].querySelector(".mc-kbd")).toBeNull();
    cleanup();
    render(<CommandPalette isOpen onClose={vi.fn()} commands={commands} platform="win" />);
    expect(screen.getAllByRole("option")[0].querySelector(".mc-kbd")?.textContent).toBe("Ctrl+S");
  });

  it("命令模式：输入过滤，回车执行并关闭", async () => {
    const onClose = vi.fn();
    render(<CommandPalette isOpen onClose={onClose} commands={commands} platform="mac" />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "AI" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(commands[1].handler).toHaveBeenCalledTimes(1));
  });

  it("方向键移动选中项，Esc 关闭", () => {
    const onClose = vi.fn();
    render(<CommandPalette isOpen onClose={onClose} commands={commands} platform="mac" />);
    const input = screen.getByRole("combobox");
    expect(screen.getAllByRole("option")[0].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("输入法选字时的按键归输入法：回车不执行命令，方向键不换选中项，Esc 不关闭", () => {
    const onClose = vi.fn();
    render(<CommandPalette isOpen onClose={onClose} commands={commands} />);
    const input = screen.getByRole("combobox");
    for (const key of ["ArrowDown", "Enter", "Escape"])
      fireEvent.keyDown(input, { key, isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option")[0].getAttribute("aria-selected")).toBe("true");
  });

  it("文件模式：列出工作区文件，输入过滤，回车打开", async () => {
    const onClose = vi.fn();
    const onOpenFile = vi.fn();
    render(
      <CommandPalette
        isOpen
        mode="files"
        workspaceRoot="/ws"
        onClose={onClose}
        onOpenFile={onOpenFile}
        commands={commands}
      />,
    );
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(4));
    expect(getAllFiles).toHaveBeenCalledWith("/ws");
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "gre" } });
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain("greet.ts");
    expect(options[0].textContent).toContain("src/utils");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onOpenFile).toHaveBeenCalledWith("/ws/src/utils/greet.ts", "greet.ts");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("文件模式：点击某一项也能打开", async () => {
    const onOpenFile = vi.fn();
    render(
      <CommandPalette
        isOpen
        mode="files"
        workspaceRoot="/ws"
        onClose={vi.fn()}
        onOpenFile={onOpenFile}
        commands={commands}
      />,
    );
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(4));
    fireEvent.click(screen.getByText("README.md"));
    expect(onOpenFile).toHaveBeenCalledWith("/ws/README.md", "README.md");
  });

  it("文件模式：没有打开文件夹时给出提示，不去读文件列表", async () => {
    render(
      <CommandPalette
        isOpen
        mode="files"
        workspaceRoot={null}
        onClose={vi.fn()}
        commands={commands}
      />,
    );
    expect(screen.getByText("还没有打开文件夹")).toBeTruthy();
    await act(async () => {
      await Promise.resolve();
    });
    expect(getAllFiles).not.toHaveBeenCalled();
  });

  it("文件模式：读取失败时说明原因，而不是显示空列表", async () => {
    getAllFiles.mockResolvedValue({ success: false, error: "EACCES" });
    render(
      <CommandPalette
        isOpen
        mode="files"
        workspaceRoot="/ws"
        onClose={vi.fn()}
        commands={commands}
      />,
    );
    await waitFor(() => expect(screen.getByText("读取文件列表失败")).toBeTruthy());
  });

  it("没有图标字形", async () => {
    const { container } = render(
      <CommandPalette isOpen onClose={vi.fn()} commands={commands} platform="win" />,
    );
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });
});
