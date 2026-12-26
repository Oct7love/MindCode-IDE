/**
 * 面包屑的路径拆分：文件相对工作区的各级目录。
 */

function toSegments(path: string): string[] {
  return path.split(/[/\\]/).filter(Boolean);
}

/** 文件在工作区内时返回相对路径的各段，否则只返回文件名 */
export function breadcrumbSegments(filePath: string, workspaceRoot: string | null): string[] {
  const file = toSegments(filePath);
  if (!workspaceRoot) return file.slice(-1);
  const root = toSegments(workspaceRoot);
  const inside = file.length > root.length && root.every((segment, i) => segment === file[i]);
  return inside ? file.slice(root.length) : file.slice(-1);
}
