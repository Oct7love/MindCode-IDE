import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, type RenderResult } from "@testing-library/react";
import type { ReactNode } from "react";
import { VirtualFileTree } from "../../../renderer/components/VirtualFileTree";
import { buildGitDecorations } from "../../../renderer/components/fileTree/gitDecorations";
import type { TreeNode } from "../../../renderer/stores";

// 虚拟列表依赖真实的滚动容器尺寸；这里直接渲染全部行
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
    children: [
      { name: "a.ts", type: "file", path: "/ws/src/a.ts" },
      { name: "b.ts", type: "file", path: "/ws/src/b.ts" },
    ],
  },
  { name: "README.md", type: "file", path: "/ws/README.md" },
];

const git = buildGitDecorations([{ path: "src/a.ts", status: "modified", staged: false }], "/ws");

function renderTree(
  props: Partial<React.ComponentProps<typeof VirtualFileTree>> = {},
): RenderResult &
  Record<"onSelect" | "onContextMenu" | "onLoadChildren", ReturnType<typeof vi.fn>> {
  const handlers = {
    onSelect: vi.fn(),
    onContextMenu: vi.fn(),
    onLoadChildren: vi.fn().mockResolvedValue([]),
  };
  const utils = render(
    <VirtualFileTree tree={tree()} selected="" contextMenuPath={null} {...handlers} {...props} />,
  );
  return { ...utils, ...handlers };
}

describe("VirtualFileTree", () => {
  afterEach(cleanup);

  it("根级文件夹默认展开，行是 treeitem", () => {
    renderTree();
    expect(screen.getByTestId("tree-node-a.ts").getAttribute("role")).toBe("treeitem");
    expect(screen.getByTestId("tree-node-src").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("tree-node-README.md").getAttribute("aria-expanded")).toBeNull();
  });

  it("有改动的文件显示 Git 字母，所在文件夹显示圆点，其余不显示", () => {
    renderTree({ gitDecorations: git });
    expect(screen.getByTestId("tree-git-a.ts").textContent).toBe("M");
    expect(screen.getByTestId("tree-git-a.ts").getAttribute("title")).toBe("已修改");
    expect(screen.getByTestId("tree-git-dot-src")).toBeTruthy();
    expect(screen.queryByTestId("tree-git-b.ts")).toBeNull();
    expect(screen.queryByTestId("tree-git-README.md")).toBeNull();
  });

  it("选中的行带 selected 类与 aria-selected", () => {
    renderTree({ selected: "/ws/src/a.ts" });
    const row = screen.getByTestId("tree-node-a.ts");
    expect(row.classList.contains("selected")).toBe(true);
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("tree-node-b.ts").getAttribute("aria-selected")).toBe("false");
  });

  it("点击文件夹收起，点击文件触发 onSelect", () => {
    const { onSelect } = renderTree();
    fireEvent.click(screen.getByTestId("tree-node-a.ts"));
    expect(onSelect).toHaveBeenCalledWith("/ws/src/a.ts", "a.ts");
    fireEvent.click(screen.getByTestId("tree-node-src"));
    expect(screen.queryByTestId("tree-node-a.ts")).toBeNull();
    expect(screen.getByTestId("tree-node-src").getAttribute("aria-expanded")).toBe("false");
  });

  it("collapseSignal 变化时收起全部文件夹", () => {
    const nodes = tree();
    const props = {
      selected: "",
      contextMenuPath: null,
      onSelect: vi.fn(),
      onContextMenu: vi.fn(),
      onLoadChildren: vi.fn().mockResolvedValue([]),
    };
    const { rerender } = render(<VirtualFileTree tree={nodes} collapseSignal={0} {...props} />);
    expect(screen.getByTestId("tree-node-a.ts")).toBeTruthy();
    rerender(<VirtualFileTree tree={nodes} collapseSignal={1} {...props} />);
    expect(screen.queryByTestId("tree-node-a.ts")).toBeNull();
    expect(screen.getByTestId("tree-node-src")).toBeTruthy();
  });

  it("每级缩进 14px，带一条缩进引导线", () => {
    renderTree();
    const child = screen.getByTestId("tree-node-a.ts");
    const root = screen.getByTestId("tree-node-README.md");
    expect(child.querySelectorAll(".tree-indent-guide")).toHaveLength(1);
    expect(root.querySelectorAll(".tree-indent-guide")).toHaveLength(0);
  });
});
