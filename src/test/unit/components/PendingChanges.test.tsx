import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { PendingChanges } from "../../../renderer/components/AIPanel/PendingChanges";
import { useFileStore } from "../../../renderer/stores";
import { iconGlyphs } from "../styles/css-helpers";

const service = vi.hoisted(() => ({
  getCheckpoints: vi.fn(),
  subscribeCheckpoints: vi.fn(),
  rollback: vi.fn(),
  confirmCheckpoint: vi.fn(),
}));
vi.mock("../../../renderer/services/agentToolService", () => ({ agentToolService: service }));

const readFile = vi.fn();

const CHECKPOINTS = [
  {
    id: "cp1",
    filePath: "/ws/src/index.ts",
    originalContent: "a\nb\nc",
    writtenContent: "a\nx\nc\nd",
    timestamp: 1,
  },
  { id: "cp2", filePath: "/ws/src/utils/gone.ts", originalContent: "x", timestamp: 2 },
];

/** 渲染并等首轮读取文件完成 */
async function renderCard(): Promise<void> {
  render(<PendingChanges />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("PendingChanges", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.getCheckpoints.mockReturnValue(CHECKPOINTS);
    service.rollback.mockResolvedValue({ success: true });
    readFile.mockImplementation(async (path: string) =>
      path.endsWith("index.ts")
        ? { success: true, data: "a\nx\nc\nd" }
        : { success: false, error: "ENOENT" },
    );
    vi.stubGlobal("mindcode", { fs: { readFile } });
    useFileStore.setState({ workspaceRoot: "/ws" });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("没有待审阅的修改时不渲染", async () => {
    service.getCheckpoints.mockReturnValue([]);
    await renderCard();
    expect(screen.queryByTestId("pending-changes")).toBeNull();
  });

  it("列出每个文件、相对目录和增删行数", async () => {
    await renderCard();
    const card = screen.getByTestId("pending-changes");
    expect(card.textContent).toContain("2 个文件待审阅");
    const rows = within(card).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("index.ts");
    expect(rows[0].textContent).toContain("src");
    expect(within(rows[0]).getByTestId("change-added").textContent).toBe("+2");
    expect(within(rows[0]).getByTestId("change-removed").textContent).toBe("-1");
  });

  it("读不出当前内容的文件照样列出，只是不显示行数", async () => {
    await renderCard();
    const row = within(screen.getByTestId("pending-changes")).getAllByRole("listitem")[1];
    expect(row.textContent).toContain("gone.ts");
    expect(within(row).queryByTestId("change-added")).toBeNull();
    expect(within(row).queryByTestId("change-removed")).toBeNull();
  });

  it("接受某个文件只确认那一个检查点", async () => {
    await renderCard();
    const row = within(screen.getByTestId("pending-changes")).getAllByRole("listitem")[0];
    fireEvent.click(within(row).getByRole("button", { name: /保留/ }));
    expect(service.confirmCheckpoint).toHaveBeenCalledTimes(1);
    expect(service.confirmCheckpoint).toHaveBeenCalledWith("cp1");
  });

  it("撤销失败时条目保留并显示原因", async () => {
    service.rollback.mockResolvedValue({ success: false, error: "回滚写入失败" });
    await renderCard();
    const row = within(screen.getByTestId("pending-changes")).getAllByRole("listitem")[0];
    await act(async () => {
      fireEvent.click(within(row).getByRole("button", { name: /还原/ }));
    });
    expect(service.rollback).toHaveBeenCalledWith("cp1");
    const after = within(screen.getByTestId("pending-changes")).getAllByRole("listitem")[0];
    expect(after.textContent).toContain("index.ts");
    expect(within(after).getByRole("alert").textContent).toContain("回滚写入失败");
  });

  it("还原修改逐个文件写回原内容，保留修改逐个确认", async () => {
    await renderCard();
    const card = screen.getByTestId("pending-changes");
    const accept = within(card).getByRole("button", { name: "保留修改" });
    expect(accept.classList.contains("mc-button--primary")).toBe(true);
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "还原 1 个文件" }));
    });
    expect(service.rollback.mock.calls.map((c) => c[0])).toEqual(["cp1"]);
    fireEvent.click(within(card).getByRole("button", { name: "保留修改" }));
    expect(service.confirmCheckpoint.mock.calls.map((c) => c[0])).toEqual(["cp1", "cp2"]);
  });

  it("同一个文件被写了两次：合并成一行，行数和撤销都以最早的原内容为准", async () => {
    service.getCheckpoints.mockReturnValue([
      {
        id: "late",
        filePath: "/ws/src/index.ts",
        originalContent: "a\nx\nc",
        writtenContent: "a\nx\nc\nd",
        timestamp: 9,
      },
      {
        id: "early",
        filePath: "/ws/src/index.ts",
        originalContent: "a\nb\nc",
        writtenContent: "a\nx\nc\nd",
        timestamp: 1,
      },
    ]);
    await renderCard();
    const card = screen.getByTestId("pending-changes");
    expect(card.textContent).toContain("1 个文件待审阅");
    const rows = within(card).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByTestId("change-added").textContent).toBe("+2");
    await act(async () => {
      fireEvent.click(within(rows[0]).getByRole("button", { name: /还原/ }));
    });
    // 只写回最早的那份；后来的检查点作废，不再拿它覆盖一次
    expect(service.rollback.mock.calls.map((c) => c[0])).toEqual(["early"]);
    expect(service.confirmCheckpoint.mock.calls.map((c) => c[0])).toEqual(["late"]);
  });

  it("没有图标字形，也没有写死颜色的内联样式", async () => {
    await renderCard();
    const card = screen.getByTestId("pending-changes");
    expect(iconGlyphs(card.textContent ?? "")).toEqual([]);
    expect(card.querySelectorAll('[style*="color"], [style*="background"]')).toHaveLength(0);
  });
});

it("文件变化或有未保存的编辑时不允许还原", async () => {
  service.getCheckpoints.mockReturnValue(CHECKPOINTS.slice(0, 1));
  readFile.mockResolvedValue({ success: true, data: "a\nx\nc\nd" });
  vi.stubGlobal("mindcode", { fs: { readFile } });
  useFileStore.setState({ workspaceRoot: "/ws", openFiles: [] });
  await renderCard();
  const undo = screen.getByRole("button", { name: "还原 index.ts" }) as HTMLButtonElement;
  expect(undo.disabled).toBe(false);
  await act(async () => {
    useFileStore.setState({
      openFiles: [
        { id: "1", path: "/ws/src/index.ts", name: "index.ts", content: "暂存", isDirty: true },
      ],
    });
  });
  expect(undo.disabled).toBe(true);
  readFile.mockResolvedValue({ success: true, data: "用户编辑" });
  await act(async () => {
    useFileStore.setState({ openFiles: [] });
  });
  expect(undo.disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("内容或编码有变化");
  cleanup();
  vi.unstubAllGlobals();
});
