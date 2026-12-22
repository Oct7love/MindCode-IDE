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
    role,
    ariaLabel,
  }: {
    items: unknown[];
    renderItem: (item: unknown, index: number) => ReactNode;
    role?: string;
    ariaLabel?: string;
  }) => (
    <div role={role} aria-label={ariaLabel} data-testid="virtual-list">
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

  it("列表容器是 tree 角色（由组件自己提供，不是测试替身给的）", () => {
    renderTree();
    const list = screen.getByTestId("virtual-list");
    expect(list.getAttribute("role")).toBe("tree");
    expect(list.getAttribute("aria-label")).toBe("文件");
  });

  describe("文件变化后重新载入整棵树", () => {
    const nested = (): TreeNode[] => [
      {
        name: "src",
        type: "folder",
        path: "/ws/src",
        children: [
          {
            name: "utils",
            type: "folder",
            path: "/ws/src/utils",
            children: [{ name: "greet.ts", type: "file", path: "/ws/src/utils/greet.ts" }],
          },
        ],
      },
    ];
    const props = {
      selected: "",
      contextMenuPath: null,
      onSelect: vi.fn(),
      onContextMenu: vi.fn(),
      onLoadChildren: vi.fn().mockResolvedValue([]),
    };

    it("展开过的嵌套文件夹保持展开（保存文件不会把树收起来）", () => {
      const { rerender } = render(<VirtualFileTree tree={nested()} resetKey="/ws" {...props} />);
      fireEvent.click(screen.getByTestId("tree-node-utils"));
      expect(screen.getByTestId("tree-node-greet.ts")).toBeTruthy();
      rerender(<VirtualFileTree tree={nested()} resetKey="/ws" {...props} />);
      expect(screen.getByTestId("tree-node-greet.ts")).toBeTruthy();
    });

    it("重新载入的树只带回前几层：仍然展开着的深层文件夹会重新读取内容，不会变成“展开但是空的”", async () => {
      const lazy = (): TreeNode[] => [
        {
          name: "src",
          type: "folder",
          path: "/ws/src",
          children: [{ name: "utils", type: "folder", path: "/ws/src/utils" }],
        },
      ];
      const onLoadChildren = vi
        .fn()
        .mockResolvedValue([{ name: "greet.ts", type: "file", path: "/ws/src/utils/greet.ts" }]);
      const lazyProps = { ...props, onLoadChildren };
      const { rerender } = render(<VirtualFileTree tree={lazy()} resetKey="/ws" {...lazyProps} />);
      fireEvent.click(screen.getByTestId("tree-node-utils"));
      expect(await screen.findByTestId("tree-node-greet.ts")).toBeTruthy();
      expect(onLoadChildren).toHaveBeenCalledTimes(1);

      rerender(<VirtualFileTree tree={lazy()} resetKey="/ws" {...lazyProps} />);
      expect(await screen.findByTestId("tree-node-greet.ts")).toBeTruthy();
      expect(onLoadChildren).toHaveBeenCalledTimes(2);
      expect(onLoadChildren).toHaveBeenLastCalledWith("/ws/src/utils");
    });

    it("三层以上都展开着时，重新载入后逐层读回来（父级读完才出现的子文件夹也要读）", async () => {
      // 整树重载只带回两层：src 与 src/renderer；更深的要靠懒加载
      const shallow = (): TreeNode[] => [
        {
          name: "src",
          type: "folder",
          path: "/ws/src",
          children: [{ name: "renderer", type: "folder", path: "/ws/src/renderer" }],
        },
      ];
      const disk: Record<string, TreeNode[]> = {
        "/ws/src/renderer": [
          { name: "components", type: "folder", path: "/ws/src/renderer/components" },
        ],
        "/ws/src/renderer/components": [
          { name: "AIPanel", type: "folder", path: "/ws/src/renderer/components/AIPanel" },
        ],
        "/ws/src/renderer/components/AIPanel": [
          { name: "b.ts", type: "file", path: "/ws/src/renderer/components/AIPanel/b.ts" },
        ],
      };
      // 每次读取都给出新的节点对象，和真实的 IPC 一样
      const onLoadChildren = vi.fn(async (key: string) =>
        (disk[key] ?? []).map((node) => ({ ...node })),
      );
      const deepProps = { ...props, onLoadChildren };
      const { rerender } = render(
        <VirtualFileTree tree={shallow()} resetKey="/ws" {...deepProps} />,
      );
      fireEvent.click(screen.getByTestId("tree-node-renderer"));
      fireEvent.click(await screen.findByTestId("tree-node-components"));
      fireEvent.click(await screen.findByTestId("tree-node-AIPanel"));
      expect(await screen.findByTestId("tree-node-b.ts")).toBeTruthy();

      // 保存文件：整棵树换成新的、只有两层
      rerender(<VirtualFileTree tree={shallow()} resetKey="/ws" {...deepProps} />);
      expect(await screen.findByTestId("tree-node-b.ts")).toBeTruthy();
      expect(screen.getByTestId("tree-node-components").getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByTestId("tree-node-AIPanel").getAttribute("aria-expanded")).toBe("true");
    });

    it("换工作区时路径先变、新树后到：默认展开按新树算，不按旧树", () => {
      const other = (): TreeNode[] => [
        {
          name: "lib",
          type: "folder",
          path: "/other/lib",
          children: [{ name: "a.ts", type: "file", path: "/other/lib/a.ts" }],
        },
      ];
      const first = nested();
      const { rerender } = render(<VirtualFileTree tree={first} resetKey="/ws" {...props} />);
      // 第一拍：工作区路径已经是新的，树还是旧的那一棵
      rerender(<VirtualFileTree tree={first} resetKey="/other" {...props} />);
      // 第二拍：新树到了
      rerender(<VirtualFileTree tree={other()} resetKey="/other" {...props} />);
      expect(screen.getByTestId("tree-node-lib").getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByTestId("tree-node-a.ts")).toBeTruthy();
    });

    it("全部折叠之后保持折叠", () => {
      const { rerender } = render(
        <VirtualFileTree tree={nested()} resetKey="/ws" collapseSignal={0} {...props} />,
      );
      rerender(<VirtualFileTree tree={nested()} resetKey="/ws" collapseSignal={1} {...props} />);
      expect(screen.getByTestId("tree-node-src").getAttribute("aria-expanded")).toBe("false");
      rerender(<VirtualFileTree tree={nested()} resetKey="/ws" collapseSignal={1} {...props} />);
      expect(screen.getByTestId("tree-node-src").getAttribute("aria-expanded")).toBe("false");
    });

    it("换了工作区才恢复成“只展开根级文件夹”", () => {
      const { rerender } = render(<VirtualFileTree tree={nested()} resetKey="/ws" {...props} />);
      fireEvent.click(screen.getByTestId("tree-node-src"));
      expect(screen.getByTestId("tree-node-src").getAttribute("aria-expanded")).toBe("false");
      rerender(<VirtualFileTree tree={nested()} resetKey="/other" {...props} />);
      expect(screen.getByTestId("tree-node-src").getAttribute("aria-expanded")).toBe("true");
    });

    it("树一开始是空的、稍后才载入时，根级文件夹照常默认展开", () => {
      const { rerender } = render(<VirtualFileTree tree={[]} resetKey="/ws" {...props} />);
      rerender(<VirtualFileTree tree={nested()} resetKey="/ws" {...props} />);
      expect(screen.getByTestId("tree-node-src").getAttribute("aria-expanded")).toBe("true");
    });
  });
});
