import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { WriteFileToolBlock } from "../../../renderer/components/AIPanel/WriteFileToolBlock";
import { useFileStore } from "../../../renderer/stores";

const service = vi.hoisted(() => ({ getCheckpoints: vi.fn(() => [] as unknown[]) }));
vi.mock("../../../renderer/services/agentToolService", () => ({ agentToolService: service }));

vi.mock("../../../renderer/components/AIPanel/DiffBlock", () => ({
  DiffBlock: ({ filePath, oldContent, newContent }: Record<string, string>) => (
    <div data-testid="diff" data-path={filePath} data-old={oldContent} data-new={newContent} />
  ),
}));

const readFile = vi.fn();

function renderBlock(filePath: string): void {
  render(
    <WriteFileToolBlock id="w1" filePath={filePath} newContent={"新内容\n"} status="success" />,
  );
}

describe("WriteFileToolBlock 读取原内容", () => {
  beforeEach(() => {
    readFile.mockReset().mockResolvedValue({ success: true, data: "旧内容\n" });
    service.getCheckpoints.mockReturnValue([]);
    vi.stubGlobal("mindcode", { fs: { readFile } });
    useFileStore.setState({ workspaceRoot: "/ws" });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("模型给的是相对路径时，按工作区根解析后再读，差异才对得上", async () => {
    renderBlock("src/utils/greet.ts");
    const diff = await screen.findByTestId("diff");
    expect(readFile).toHaveBeenCalledWith("/ws/src/utils/greet.ts");
    expect(diff.getAttribute("data-old")).toBe("旧内容\n");
  });

  it("绝对路径原样使用（含 Windows 盘符）", async () => {
    renderBlock("/elsewhere/a.ts");
    await screen.findByTestId("diff");
    expect(readFile).toHaveBeenCalledWith("/elsewhere/a.ts");
    cleanup();
    readFile.mockClear();
    renderBlock("C:\\proj\\a.ts");
    await screen.findByTestId("diff");
    expect(readFile).toHaveBeenCalledWith("C:\\proj\\a.ts");
  });

  it("这个文件有检查点时，以检查点里保存的原内容为准（文件已经被写过，再读只会读到新内容）", async () => {
    service.getCheckpoints.mockReturnValue([
      {
        id: "cp1",
        filePath: "/ws/src/utils/greet.ts",
        originalContent: "写入之前\n",
        timestamp: 1,
      },
    ]);
    readFile.mockResolvedValue({ success: true, data: "新内容\n" });
    renderBlock("src/utils/greet.ts");
    const diff = await screen.findByTestId("diff");
    await waitFor(() => expect(diff.getAttribute("data-old")).toBe("写入之前\n"));
  });

  it("读不到（新文件）时原内容为空", async () => {
    readFile.mockResolvedValue({ success: false, error: "ENOENT" });
    renderBlock("src/new.ts");
    expect((await screen.findByTestId("diff")).getAttribute("data-old")).toBe("");
  });
});
