/**
 * VirtualFileTree - 虚拟化文件树
 *
 * 用 VirtualList 替代递归 TreeRow，将所有展开节点扁平化后
 * 只渲染可视窗口内的行，解决大项目（>1000 文件）DOM 节点爆炸问题。
 */
import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { VirtualList } from "./VirtualList";
import { getFileColor } from "./icons";
import { McIcons } from "./McIcons";
import type { TreeNode } from "../stores";
import { NO_DECORATIONS, normalizePath, type GitDecorations } from "./fileTree/gitDecorations";
import "./FileTree.css";

// 每行固定高度，与 FileTree.css 里 .tree-row 的高度保持一致
const ITEM_HEIGHT = 24;
const INDENT_BASE = 8;
const INDENT_PER_LEVEL = 14;

export interface VirtualFileTreeProps {
  tree: TreeNode[];
  selected: string;
  contextMenuPath: string | null;
  onSelect: (path: string, name: string) => void;
  onContextMenu: (e: React.MouseEvent, path: string, name: string, isFolder: boolean) => void;
  onLoadChildren: (path: string) => Promise<TreeNode[]>;
  /** Git 状态标记：文件的字母、含改动文件夹的圆点 */
  gitDecorations?: GitDecorations;
  /** 数值变化时收起全部文件夹 */
  collapseSignal?: number;
  /** 工作区根路径：它变了才把展开状态恢复成默认（只展开根级文件夹） */
  resetKey?: string | null;
  className?: string;
}

/** 还没有为任何工作区设置过默认展开状态 */
const UNINITIALIZED = "\u0000uninitialized";

/** 扁平化后的单行数据 */
interface FlatNode {
  node: TreeNode;
  depth: number;
  isFolder: boolean;
  isOpen: boolean;
  isLoading: boolean;
}

/** 文件夹优先、同类型按名称字母序排序 */
function sortNodes(nodes: TreeNode[]): TreeNode[] {
  return [...nodes].sort((a, b) => {
    if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * 将树递归展开为有序扁平数组。
 * 仅当节点路径存在于 openPaths 时才递归其子节点。
 */
function flattenTree(
  nodes: TreeNode[],
  depth: number,
  openPaths: Set<string>,
  loadingPaths: Set<string>,
): FlatNode[] {
  const result: FlatNode[] = [];
  for (const node of sortNodes(nodes)) {
    const key = node.path || node.name;
    const isFolder = node.type === "folder";
    const isOpen = isFolder && openPaths.has(key);
    const isLoading = isFolder && loadingPaths.has(key);
    result.push({ node, depth, isFolder, isOpen, isLoading });
    if (isOpen && node.children && node.children.length > 0) {
      result.push(...flattenTree(node.children, depth + 1, openPaths, loadingPaths));
    }
  }
  return result;
}

/** 收集 depth=0 的文件夹路径，用于初始化默认展开状态 */
function collectRootFolderKeys(nodes: TreeNode[]): string[] {
  return nodes.filter((n) => n.type === "folder").map((n) => n.path || n.name);
}

/** 单行渲染（memo 避免列表滚动时无关行重渲染） */
const TreeLine = React.memo(function TreeLine({
  flat,
  selected,
  contextMenuPath,
  git,
  onToggle,
  onSelect,
  onContextMenu,
}: {
  flat: FlatNode;
  selected: string;
  contextMenuPath: string | null;
  git: GitDecorations;
  onToggle: (key: string) => void;
  onSelect: (path: string, name: string) => void;
  onContextMenu: (e: React.MouseEvent, path: string, name: string, isFolder: boolean) => void;
}) {
  const { node, depth, isFolder, isOpen, isLoading } = flat;
  const key = node.path || node.name;
  const paddingLeft = INDENT_BASE + depth * INDENT_PER_LEVEL;
  const gitKey = normalizePath(node.path || "");
  const decoration = isFolder ? undefined : git.files.get(gitKey);
  const folderChanged = isFolder && git.folders.has(gitKey);
  const isSelected = selected === node.path;

  const handleClick = useCallback(() => {
    if (isFolder) onToggle(key);
    else onSelect(node.path || node.name, node.name);
  }, [isFolder, key, node.path, node.name, onToggle, onSelect]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onContextMenu(e, node.path || "", node.name, isFolder);
    },
    [node.path, node.name, isFolder, onContextMenu],
  );

  return (
    <div
      className={`tree-row${isSelected ? " selected" : ""}${contextMenuPath === node.path ? " context-active" : ""}${decoration ? ` tree-row--${decoration.tone}` : ""}`}
      data-testid={`tree-node-${node.name}`}
      role="treeitem"
      aria-selected={isSelected}
      aria-expanded={isFolder ? isOpen : undefined}
      aria-level={depth + 1}
      style={{ paddingLeft }}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
    >
      {Array.from({ length: depth }, (_, level) => (
        <span
          key={level}
          className="tree-indent-guide"
          style={{ left: INDENT_BASE + level * INDENT_PER_LEVEL + 6 }}
        />
      ))}
      <span className="tree-toggle">
        {isFolder &&
          !isLoading &&
          (isOpen ? <McIcons.ChevronDown size={12} /> : <McIcons.ChevronRight size={12} />)}
      </span>
      <span className="tree-icon" style={isFolder ? undefined : { color: getFileColor(node.name) }}>
        {isFolder ? (
          isOpen ? (
            <McIcons.FolderOpen size={14} />
          ) : (
            <McIcons.Folder size={14} />
          )
        ) : (
          <McIcons.File size={14} />
        )}
      </span>
      <span className="tree-label">{node.name}</span>
      {decoration && (
        <span className="tree-git" data-testid={`tree-git-${node.name}`} title={decoration.title}>
          {decoration.letter}
        </span>
      )}
      {folderChanged && (
        <span className="tree-git-dot" data-testid={`tree-git-dot-${node.name}`} title="包含改动" />
      )}
    </div>
  );
});

export const VirtualFileTree: React.FC<VirtualFileTreeProps> = React.memo(
  ({
    tree,
    selected,
    contextMenuPath,
    onSelect,
    onContextMenu,
    onLoadChildren,
    gitDecorations = NO_DECORATIONS,
    collapseSignal,
    resetKey,
    className,
  }) => {
    // 已展开文件夹的路径集合；depth=0 的文件夹默认展开
    const [openPaths, setOpenPaths] = useState<Set<string>>(
      () => new Set(collectRootFolderKeys(tree)),
    );
    // 正在异步加载子节点的路径集合
    const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());

    // 展开状态只在“换了工作区”或“这个工作区的树第一次载入”时设成默认值。
    // 保存文件、刷新都会让整棵树重新载入（tree 换成新数组），那时要保留用户展开 / 折叠的结果。
    const initializedFor = useRef<{ key: string | null | undefined; tree: TreeNode[] }>({
      key: tree.length > 0 ? resetKey : UNINITIALIZED,
      tree,
    });
    useEffect(() => {
      const seen = initializedFor.current;
      if (seen.key === resetKey) {
        seen.tree = tree;
        return;
      }
      // 换工作区时路径先变、新树晚一拍才到：树还是旧的那一棵就再等等，不拿旧树算默认展开
      if (tree.length === 0 || tree === seen.tree) return;
      initializedFor.current = { key: resetKey, tree };
      setOpenPaths(new Set(collectRootFolderKeys(tree)));
      setLoadingPaths(new Set());
    }, [tree, resetKey]);

    // 外部要求“全部折叠”：首次渲染不触发，只在数值变化时收起
    const collapseSeen = useRef(collapseSignal);
    useEffect(() => {
      if (collapseSeen.current === collapseSignal) return;
      collapseSeen.current = collapseSignal;
      setOpenPaths(new Set());
    }, [collapseSignal]);

    const openPathsRef = useRef(openPaths);
    openPathsRef.current = openPaths;

    /**
     * 读取一个文件夹的子节点并挂到节点上（节点是可变对象，读完后靠 loadingPaths 的变化触发重算）。
     * 读回来的子文件夹里如果有仍然展开着的，接着往下读：整树重载之后它们是第一次出现，没有别人会去读。
     */
    const loadChildren = useCallback(
      (key: string, node: TreeNode): void => {
        const finish = (): void =>
          setLoadingPaths((lp) => {
            const next = new Set(lp);
            next.delete(key);
            return next;
          });
        setLoadingPaths((lp) => new Set(lp).add(key));
        onLoadChildren(key)
          .then((children) => {
            node.children = children;
            for (const child of children) {
              const childKey = child.path || child.name;
              const empty = !child.children || child.children.length === 0;
              if (child.type === "folder" && empty && openPathsRef.current.has(childKey)) {
                loadChildren(childKey, child);
              }
            }
            finish();
          })
          .catch(finish);
      },
      [onLoadChildren],
    );

    // 整棵树重新载入时只带回前几层。仍然展开着、但子节点没带回来的文件夹，重新读取一次内容，
    // 否则它们会显示成“展开但是空的”。只在 tree 换了的时候做，不会循环。
    useEffect(() => {
      for (const key of openPathsRef.current) {
        const node = findNodeByKey(tree, key);
        if (node && node.type === "folder" && (!node.children || node.children.length === 0)) {
          loadChildren(key, node);
        }
      }
    }, [tree, loadChildren]);

    const handleToggle = useCallback(
      (key: string) => {
        setOpenPaths((prev) => {
          const next = new Set(prev);
          if (next.has(key)) {
            next.delete(key);
            return next;
          }
          next.add(key);
          // 需要懒加载时触发，不阻塞 UI
          const node = findNodeByKey(tree, key);
          if (node && (!node.children || node.children.length === 0)) loadChildren(key, node);
          return next;
        });
      },
      [tree, loadChildren],
    );

    // 扁平化结果随展开状态、加载状态变化重算
    const flatNodes = useMemo(
      () => flattenTree(tree, 0, openPaths, loadingPaths),
      [tree, openPaths, loadingPaths],
    );

    const renderItem = useCallback(
      (flat: FlatNode) => (
        <TreeLine
          flat={flat}
          selected={selected}
          contextMenuPath={contextMenuPath}
          git={gitDecorations}
          onToggle={handleToggle}
          onSelect={onSelect}
          onContextMenu={onContextMenu}
        />
      ),
      [selected, contextMenuPath, gitDecorations, handleToggle, onSelect, onContextMenu],
    );

    return (
      <VirtualList
        items={flatNodes}
        itemHeight={ITEM_HEIGHT}
        renderItem={renderItem}
        overscan={8}
        className={className}
        role="tree"
        ariaLabel="文件"
        style={{ flex: 1, minHeight: 0 }}
      />
    );
  },
);

VirtualFileTree.displayName = "VirtualFileTree";

/** 在树中按 path/name 查找节点（广度优先，避免深递归） */
function findNodeByKey(nodes: TreeNode[], key: string): TreeNode | undefined {
  const queue = [...nodes];
  while (queue.length > 0) {
    const node = queue.shift()!;
    if ((node.path || node.name) === key) return node;
    if (node.children) queue.push(...node.children);
  }
  return undefined;
}
