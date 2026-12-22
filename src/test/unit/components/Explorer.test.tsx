import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, type RenderResult } from "@testing-library/react";
import type { ReactNode } from "react";
import { Explorer } from "../../../renderer/components/Explorer";
import type { TreeNode } from "../../../renderer/stores";

vi.mock("../../../renderer/components/VirtualList", () => ({
  VirtualList: ({
    items,
    renderItem,
  }: {
    items: unknown[];
    renderItem: (item: unknown, index: number) => ReactNode;
  }) => (
    <div role="tree">
      {items.map((item, i) => (
        <div key={i}>{renderItem(item, i)}</div>
      ))}
    </div>
  ),
}));

const tree = (): TreeNode[] => [
  {
    name: "src",
    type: "folder",
    path: "/ws/src",
    children: [{ name: "a.ts", type: "file", path: "/ws/src/a.ts" }],
  },
  { name: "README.md", type: "file", path: "/ws/README.md" },
];

function renderExplorer(
  overrides: Partial<React.ComponentProps<typeof Explorer>> = {},
): RenderResult &
  Record<
    | "onOpenFolder"
    | "onSelect"
    | "onContextMenu"
    | "onLoadChildren"
    | "onNewFile"
    | "onNewFolder"
    | "onRefresh",
    ReturnType<typeof vi.fn>
  > {
  const handlers = {
    onOpenFolder: vi.fn(),
    onSelect: vi.fn(),
    onContextMenu: vi.fn(),
    onLoadChildren: vi.fn().mockResolvedValue([]),
    onNewFile: vi.fn(),
    onNewFolder: vi.fn(),
    onRefresh: vi.fn(),
  };
  const utils = render(
    <Explorer
      workspaceRoot="/ws"
      workspaceName="demo-app"
      tree={tree()}
      selectedPath=""
      contextMenuPath={null}
      gitFiles={[]}
      {...handlers}
      {...overrides}
    />,
  );
  return { ...utils, ...handlers };
}

describe("Explorer", () => {
  afterEach(cleanup);

  it("没有打开文件夹时给出引导和“打开文件夹”按钮", () => {
    const { onOpenFolder, container } = renderExplorer({ workspaceRoot: null, tree: [] });
    expect(screen.getByTestId("explorer-empty")).toBeTruthy();
    expect(container.querySelector(".tree-header")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "打开文件夹" }));
    expect(onOpenFolder).toHaveBeenCalledTimes(1);
  });

  it("有工作区时显示工作区名和文件树", () => {
    const { container } = renderExplorer();
    expect(container.querySelector(".tree-header")?.textContent).toContain("demo-app");
    expect(screen.getByTestId("tree-node-a.ts")).toBeTruthy();
    expect(screen.queryByTestId("explorer-empty")).toBeNull();
  });

  it("四个操作按钮有中文名称，并作用在工作区根上", () => {
    const { onNewFile, onNewFolder, onRefresh } = renderExplorer();
    fireEvent.click(screen.getByRole("button", { name: "新建文件" }));
    fireEvent.click(screen.getByRole("button", { name: "新建文件夹" }));
    fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    expect(onNewFile).toHaveBeenCalledWith("/ws");
    expect(onNewFolder).toHaveBeenCalledWith("/ws");
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "全部折叠" })).toBeTruthy();
  });

  it("“全部折叠”收起展开的文件夹", () => {
    renderExplorer();
    expect(screen.getByTestId("tree-node-a.ts")).toBeTruthy();
    fireEvent.click(screen.getByTestId("explorer-collapse"));
    expect(screen.queryByTestId("tree-node-a.ts")).toBeNull();
  });

  it("把 Git 状态标到文件树上", () => {
    renderExplorer({ gitFiles: [{ path: "src/a.ts", status: "modified", staged: false }] });
    expect(screen.getByTestId("tree-git-a.ts").textContent).toBe("M");
  });

  it("在工作区名一行上右键，以工作区根为目标打开菜单", () => {
    const { onContextMenu, container } = renderExplorer();
    fireEvent.contextMenu(container.querySelector(".tree-header") as Element);
    expect(onContextMenu).toHaveBeenCalledWith(expect.anything(), "/ws", "demo-app", true);
  });
});
