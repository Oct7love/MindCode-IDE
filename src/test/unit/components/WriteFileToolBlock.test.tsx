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
const exists = vi.fn(async () => ({ success: true, data: false }));

function renderBlock(filePath: string): void {
  render(<WriteFileToolBlock filePath={filePath} newContent={"新内容\n"} status="success" />);
}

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

describe("WriteFileToolBlock 从历史里打开时读取原内容", () => {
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

  it("没有检查点时不拿现在的磁盘内容冒充：那已经是写完之后、甚至又改过的内容", async () => {
    renderBlock("src/new.ts");
    const diff = await screen.findByTestId("diff");
    expect(diff.hasAttribute("data-old")).toBe(false);
    expect(readFile).not.toHaveBeenCalled();
  });
});

describe("WriteFileToolBlock 确认时读哪个文件", () => {
  const confirm = { callId: "w", onAllow: vi.fn(), onReject: vi.fn() };

  it.each([
    ["相对路径按工作区根解析", "src/utils/greet.ts", "/ws/src/utils/greet.ts"],
    ["绝对路径原样使用", "/elsewhere/a.ts", "/elsewhere/a.ts"],
    ["Windows 盘符也是绝对路径", "C:\\proj\\a.ts", "C:\\proj\\a.ts"],
  ])("%s", async (_name, filePath, expected) => {
    render(
      <WriteFileToolBlock filePath={filePath} newContent="x" status="pending" confirm={confirm} />,
    );
    await screen.findByRole("group");
    expect(readFile).toHaveBeenCalledWith(expected);
  });
});
