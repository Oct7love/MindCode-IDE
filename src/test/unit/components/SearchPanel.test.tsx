/**
 * 搜索面板：中文文案、选项是真正的开关、点结果打开对应文件并定位、替换真的写盘。
 * fs:searchInFiles 返回的 file 是绝对路径，relativePath 才是相对工作区的路径。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { iconGlyphs } from "../styles/css-helpers";
import { useFileStore } from "../../../renderer/stores";
import { SearchPanel } from "../../../renderer/components/SearchPanel";

const WS = "/ws";
const fsApi = { searchInFiles: vi.fn(), readFile: vi.fn(), writeFile: vi.fn() };
const onOpenFile = vi.fn();

function match(rel: string, line: number, text: string, column = 1): Record<string, unknown> {
  return {
    file: `${WS}/${rel}`,
    relativePath: rel,
    line,
    column,
    text,
    matchStart: column - 1,
    matchEnd: column + 4,
  };
}

const HITS = [
  match("src/utils/greet.ts", 3, "return `Hello, ${name}!`;", 10),
  match("src/index.ts", 5, "console.log(greet(name)); // hello", 30),
  match("src/index.ts", 9, "// say hello twice", 8),
];

function renderPanel(workspacePath: string | null = WS): HTMLElement {
  return render(<SearchPanel workspacePath={workspacePath} onOpenFile={onOpenFile} />).container;
}

/** 输入后直接按回车，不等 300ms 的防抖 */
async function search(text: string): Promise<void> {
  const input = screen.getByPlaceholderText("在文件中搜索");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(fsApi.searchInFiles).toHaveBeenCalled());
  await act(async () => {});
}

beforeEach(() => {
  fsApi.searchInFiles.mockReset().mockResolvedValue({ success: true, data: HITS });
  fsApi.readFile.mockReset();
  fsApi.writeFile.mockReset().mockResolvedValue({ success: true });
  onOpenFile.mockReset();
  useFileStore.setState({ openFiles: [] });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.stubGlobal("mindcode", { fs: fsApi });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("SearchPanel", () => {
  it("没有打开文件夹时说明原因", () => {
    renderPanel(null);
    expect(screen.getByText("先打开一个文件夹，再在其中搜索")).toBeTruthy();
  });

  it("中文文案，没有图标字形；没输入时提示从哪里开始", () => {
    const container = renderPanel();
    expect(screen.getByPlaceholderText("在文件中搜索")).toBeTruthy();
    expect(screen.getByText("输入关键词开始搜索")).toBeTruthy();
    const text = container.textContent ?? "";
    for (const english of ["Search in files", "Replace", "results", "Open a folder"]) {
      expect(text).not.toContain(english);
    }
    expect(iconGlyphs(text)).toEqual([]);
  });

  it("结果按文件分组：文件名、所在目录、匹配数，以及总数", async () => {
    const container = renderPanel();
    await search("hello");
    expect(fsApi.searchInFiles).toHaveBeenCalledWith({
      workspacePath: WS,
      query: "hello",
      maxResults: 200,
    });
    expect(screen.getByText("3 个结果，2 个文件")).toBeTruthy();
    const greet = screen.getByRole("button", { name: /greet\.ts/ });
    expect(within(greet).getByText("src/utils")).toBeTruthy();
    expect(within(greet).getByText("1")).toBeTruthy();
    expect(greet.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelectorAll(".search-hit").length).toBeGreaterThan(0);
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("点一条结果：用绝对路径打开那个文件，并定位到匹配的行列", async () => {
    renderPanel();
    await search("hello");
    fireEvent.click(screen.getByRole("button", { name: /say hello twice/ }));
    expect(onOpenFile).toHaveBeenCalledWith("/ws/src/index.ts", "index.ts", { line: 9, column: 8 });
  });

  it("同一行命中两次只显示一行，两处都高亮，数量仍按命中次数算", async () => {
    const text = "function DueBadge({ dueAt }: { dueAt: number })";
    fsApi.searchInFiles.mockResolvedValue({
      success: true,
      data: [match("src/a.tsx", 3, text, 20), match("src/a.tsx", 3, text, 31)],
    });
    const container = renderPanel();
    await search("dueAt");
    expect(screen.getByText("2 个结果，1 个文件")).toBeTruthy();
    const rows = [...container.querySelectorAll(".search-match")];
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelectorAll(".search-hit")).toHaveLength(2);
    // 侧栏很窄：从命中的词附近开始显示
    expect(rows[0].querySelector(".search-match-text")?.textContent?.startsWith("…")).toBe(true);
    fireEvent.click(rows[0]);
    expect(onOpenFile).toHaveBeenCalledWith("/ws/src/a.tsx", "a.tsx", { line: 3, column: 20 });
  });

  it("点文件行收起 / 展开它的结果", async () => {
    renderPanel();
    await search("hello");
    const file = screen.getByRole("button", { name: /index\.ts/ });
    fireEvent.click(file);
    expect(file.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /say hello twice/ })).toBeNull();
  });

  it("“区分大小写”是开关：打开后只留大小写一致的结果", async () => {
    renderPanel();
    await search("Hello");
    const toggle = screen.getByRole("button", { name: "区分大小写" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("3 个结果，2 个文件")).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(screen.getByText("1 个结果，1 个文件")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /index\.ts/ })).toBeNull();
  });

  it("展开“替换”后出现替换输入框；“全部替换”按绝对路径读写每个文件，然后重新搜索", async () => {
    fsApi.readFile.mockImplementation(async (p: string) => ({
      success: true,
      data: p.endsWith("greet.ts")
        ? "return `Hello, ${name}!`;\n"
        : "// hello\n// say hello twice\n",
    }));
    renderPanel();
    await search("hello");
    expect(screen.queryByPlaceholderText("替换为")).toBeNull();
    const expand = screen.getByRole("button", { name: "替换" });
    fireEvent.click(expand);
    expect(expand.getAttribute("aria-expanded")).toBe("true");
    fireEvent.change(screen.getByPlaceholderText("替换为"), { target: { value: "howdy" } });
    const before = fsApi.searchInFiles.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "全部替换" }));
    await waitFor(() => expect(fsApi.writeFile).toHaveBeenCalledTimes(2));
    expect(fsApi.readFile).toHaveBeenCalledWith("/ws/src/utils/greet.ts");
    expect(fsApi.writeFile).toHaveBeenCalledWith(
      "/ws/src/utils/greet.ts",
      "return `howdy, ${name}!`;\n",
      undefined,
    );
    expect(fsApi.writeFile).toHaveBeenCalledWith(
      "/ws/src/index.ts",
      "// howdy\n// say howdy twice\n",
      undefined,
    );
    await waitFor(() => expect(fsApi.searchInFiles.mock.calls.length).toBeGreaterThan(before));
  });

  it("替换写不进去时说明有几个文件失败，不当作成功", async () => {
    fsApi.readFile.mockResolvedValue({ success: true, data: "hello\n" });
    fsApi.writeFile.mockResolvedValue({ success: false, error: "EACCES" });
    renderPanel();
    await search("hello");
    fireEvent.click(screen.getByRole("button", { name: "替换" }));
    fireEvent.change(screen.getByPlaceholderText("替换为"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "全部替换" }));
    expect(await screen.findByText("有 2 个文件没有替换成功")).toBeTruthy();
  });

  it("没有结果、搜索出错各有说明", async () => {
    fsApi.searchInFiles.mockResolvedValue({ success: true, data: [] });
    renderPanel();
    await search("zzz");
    expect(screen.getByText("没有结果")).toBeTruthy();

    fsApi.searchInFiles.mockResolvedValue({ success: false, error: "Access denied" });
    await search("zzzz");
    expect(await screen.findByText("搜索失败：Access denied")).toBeTruthy();
  });

  it("先发出的搜索后返回时，不覆盖后一次搜索的结果", async () => {
    let releaseFirst: (value: unknown) => void = () => {};
    fsApi.searchInFiles
      .mockImplementationOnce(() => new Promise((resolve) => (releaseFirst = resolve)))
      .mockResolvedValueOnce({ success: true, data: [HITS[0]] });
    renderPanel();
    const input = screen.getByPlaceholderText("在文件中搜索");
    fireEvent.change(input, { target: { value: "he" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "hello" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(screen.getByText("1 个结果，1 个文件")).toBeTruthy());
    await act(async () => {
      releaseFirst({ success: true, data: HITS });
    });
    expect(screen.getByText("1 个结果，1 个文件")).toBeTruthy();
  });

  it("结果达到上限时说明只显示了一部分", async () => {
    fsApi.searchInFiles.mockResolvedValue({
      success: true,
      data: Array.from({ length: 200 }, (_, i) => match("src/big.ts", i + 1, `hello ${i}`)),
    });
    renderPanel();
    await search("hello");
    expect(screen.getByText("200 个结果，1 个文件（只显示前 200 个）")).toBeTruthy();
  });
});

describe("全部替换的安全边界", () => {
  const prepare = async (word = "hello"): Promise<HTMLButtonElement> => {
    renderPanel();
    await search(word);
    fireEvent.click(screen.getByRole("button", { name: "替换" }));
    fireEvent.change(screen.getByPlaceholderText("替换为"), { target: { value: "X" } });
    return screen.getByRole("button", { name: "全部替换" }) as HTMLButtonElement;
  };
  beforeEach(() => {
    fsApi.readFile.mockResolvedValue({ success: true, data: "hello\n", encoding: "utf8" });
  });

  it("关键词改了还没搜完时不能替换，不会拿旧关键词去改文件", async () => {
    const button = await prepare();
    expect(button.disabled).toBe(false);
    fireEvent.change(screen.getByPlaceholderText("在文件中搜索"), { target: { value: "bar" } });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(fsApi.writeFile).not.toHaveBeenCalled();
  });

  it("替换前确认，写明范围和关键词；取消就什么都不写", async () => {
    const confirm = vi.mocked(window.confirm).mockReturnValue(false);
    fireEvent.click(await prepare());
    expect(confirm.mock.calls[0][0]).toContain("2 个文件");
    expect(confirm.mock.calls[0][0]).toContain("hello");
    await act(async () => {});
    expect(fsApi.writeFile).not.toHaveBeenCalled();
  });

  it("按原编码写回；解码时已经丢了字符的文件跳过并计入失败", async () => {
    fsApi.readFile.mockImplementation(async (path: string) =>
      path.endsWith("greet.ts")
        ? { success: true, data: "hello 中文", encoding: "gbk" }
        : { success: true, data: "hello caf\uFFFD", encoding: "gbk" },
    );
    fireEvent.click(await prepare());
    expect(await screen.findByText("有 1 个文件没有替换成功")).toBeTruthy();
    expect(fsApi.writeFile.mock.calls).toEqual([["/ws/src/utils/greet.ts", "X 中文", "gbk"]]);
  });

  it("结果被截断时不能全部替换，并说明原因", async () => {
    fsApi.searchInFiles.mockResolvedValue({
      success: true,
      data: Array.from({ length: 200 }, (_, i) => match(`src/f${i}.ts`, 1, "hello")),
    });
    const button = await prepare();
    expect(button.disabled).toBe(true);
    expect(button.title).toContain("缩小范围");
  });

  it("有未保存修改的文件跳过并说明；干净的标签立即换成新内容", async () => {
    const file = (rel: string, isDirty: boolean): never =>
      ({ id: rel, path: `/ws/${rel}`, name: rel, content: "hello\n", isDirty }) as never;
    useFileStore.setState({
      openFiles: [file("src/index.ts", true), file("src/utils/greet.ts", false)],
    });
    fireEvent.click(await prepare());
    expect(await screen.findByText("1 个文件有未保存的修改，已跳过")).toBeTruthy();
    expect(fsApi.writeFile).toHaveBeenCalledTimes(1);
    const [dirty, clean] = useFileStore.getState().openFiles;
    expect(dirty.content).toBe("hello\n");
    expect(clean.content).toBe("X\n");
  });

  it("区分大小写遇到截断的结果时，不说“没有结果”", async () => {
    fsApi.searchInFiles.mockResolvedValue({
      success: true,
      data: Array.from({ length: 200 }, (_, i) => match("src/big.ts", i + 1, "width")),
    });
    renderPanel();
    await search("ID");
    fireEvent.click(screen.getByRole("button", { name: "区分大小写" }));
    expect(screen.queryByText("没有结果")).toBeNull();
    expect(screen.getByText("前 200 个结果里没有大小写一致的，请换更具体的关键词")).toBeTruthy();
  });

  it("打开文件用系统原样的路径（Windows 反斜杠不改写）", async () => {
    fsApi.searchInFiles.mockResolvedValue({
      success: true,
      data: [{ ...match("b.ts", 1, "hello"), file: "C:\\ws\\b.ts" }],
    });
    renderPanel();
    await search("hello");
    fireEvent.click(document.querySelector(".search-match") as HTMLElement);
    expect(onOpenFile.mock.calls[0][0]).toBe("C:\\ws\\b.ts");
  });

  it("换工作区后清掉旧结果", async () => {
    const { rerender } = render(<SearchPanel workspacePath={WS} onOpenFile={onOpenFile} />);
    await search("hello");
    rerender(<SearchPanel workspacePath="/other" onOpenFile={onOpenFile} />);
    expect(document.querySelector(".search-match")).toBeNull();
  });
});
