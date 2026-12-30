/**
 * 代码块上的“应用”：和 Agent 写文件走同一张确认卡片。看过差异、点了允许才写盘，写完能撤销。
 * 没写明是哪个文件时用的是当前打开的文件，整份会被换掉——必须先让人看见。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantMessage } from "../../../renderer/components/AIPanel/AssistantMessage";
import { agentToolService } from "../../../renderer/services/agentToolService";
import { useFileStore } from "../../../renderer/stores";

const writeFile = vi.fn();
let disk: Record<string, string> = {};

const show = (content: string): HTMLElement =>
  render(<AssistantMessage message={{ id: "a1", role: "assistant", content }} isLast />).container;
const card = async (name: string): Promise<HTMLElement> => {
  const found = await screen.findByRole("group", { name });
  vi.advanceTimersByTime(1000);
  return found;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
  Element.prototype.scrollIntoView = vi.fn();
  disk = { "/ws/src/a.ts": "一\n二\n三\n", "/ws/src/b.ts": "旧\n" };
  writeFile.mockReset().mockImplementation(async (path: string, data: string) => {
    disk[path] = data;
    return { success: true };
  });
  vi.stubGlobal("mindcode", {
    fs: {
      readFile: async (path: string) =>
        path in disk ? { success: true, data: disk[path] } : { success: false, error: "ENOENT" },
      exists: async (path: string) => ({ success: true, data: path in disk }),
      writeFile,
    },
  });
  agentToolService.setContext({ workspaceRoot: "/ws", getActiveFile: () => null });
  agentToolService.getCheckpoints().forEach((cp) => agentToolService.confirmCheckpoint(cp.id));
  useFileStore.setState({
    workspaceRoot: "/ws",
    openFiles: [{ id: "f1", path: "/ws/src/a.ts", name: "a.ts", content: "一\n二\n三\n" }],
    activeFileId: "f1",
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("应用代码块", () => {
  it("没写明文件时是当前打开的文件：先显示会删掉哪些行，允许了才写，之后能撤销", async () => {
    show("改成这样：\n\n```ts\nconst x = 1;\n```\n");
    fireEvent.click(screen.getByRole("button", { name: "预览差异并应用" }));
    const asking = await card("请求写入文件");
    expect(asking.textContent).toContain("a.ts");
    expect(asking.querySelector(".diff-stat")?.textContent).toBe("+1-3");
    expect(writeFile).not.toHaveBeenCalled();
    // 还没决定，按钮上不能写成正在应用
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "等待确认" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "写入文件" }));
    await waitFor(() => expect(disk["/ws/src/a.ts"]).toBe("const x = 1;"));
    const [checkpoint] = agentToolService.getCheckpoints();
    expect(checkpoint).toMatchObject({ filePath: "/ws/src/a.ts", originalContent: "一\n二\n三\n" });
  });

  it("拒绝：不写，卡片收走，按钮回到“应用”，不显示“已应用”", async () => {
    const container = show("```ts\nconst x = 1;\n```\n");
    fireEvent.click(screen.getByRole("button", { name: "预览差异并应用" }));
    await card("请求写入文件");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(await screen.findByRole("button", { name: "预览差异并应用" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "请求写入文件" })).toBeNull();
    expect(container.textContent).not.toContain("已写入");
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("上文写明了文件就用那个文件；接着点另一段代码的“应用”时换成那一段", async () => {
    show("修改 `src/b.ts`：\n\n```ts\n新\n```\n\n或者：\n\n```ts\n更新的\n```\n");
    const [first, second] = screen.getAllByRole("button", { name: "预览差异并应用" });
    fireEvent.click(first);
    expect((await card("请求写入文件")).textContent).toContain("b.ts");
    fireEvent.click(second);
    await screen.findByText("更新的", { selector: ".diff-text" });
    expect(screen.getAllByRole("group", { name: "请求写入文件" })).toHaveLength(1);
    await card("请求写入文件");
    fireEvent.click(screen.getByRole("button", { name: "写入文件" }));
    await waitFor(() => expect(disk["/ws/src/b.ts"]).toBe("更新的"));
  });

  it("等着决定的时候打开了另一个项目：卡片收走，不会写进新项目里同名的文件", async () => {
    show("修改 `src/b.ts`：\n\n```ts\n新\n```\n");
    fireEvent.click(screen.getByRole("button", { name: "预览差异并应用" }));
    await card("请求写入文件");
    act(() => useFileStore.setState({ workspaceRoot: "/other" }));
    expect(screen.queryByRole("group", { name: "请求写入文件" })).toBeNull();
    expect(await screen.findByRole("button", { name: "预览差异并应用" })).toBeTruthy();
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("回复还没写完时没有“应用”：代码可能只收到一半；写完才出现", () => {
    const reply = (isGenerating: boolean): React.ReactElement => (
      <AssistantMessage
        message={{ id: "a1", role: "assistant", content: "```ts\nconst x = 1;\n```\n" }}
        isLast
        isGenerating={isGenerating}
      />
    );
    const { rerender } = render(reply(true));
    expect(screen.queryByRole("button", { name: "预览差异并应用" })).toBeNull();
    rerender(reply(false));
    expect(screen.getByRole("button", { name: "预览差异并应用" })).toBeTruthy();
  });

  it("没打开项目时只在编辑器里打开预览，不写盘", () => {
    useFileStore.setState({ workspaceRoot: null, openFiles: [], activeFileId: null });
    show("```ts\nconst x = 1;\n```\n");
    fireEvent.click(screen.getByRole("button", { name: "预览差异并应用" }));
    expect(useFileStore.getState().openFiles).toMatchObject([
      { isPreview: true, content: "const x = 1;" },
    ]);
    expect(writeFile).not.toHaveBeenCalled();
  });
});
