/** 按目录拆开。以 / 开头的路径里，反斜杠是文件名的一部分，不能当成分隔符 */
export function pathSegments(path: string): string[] {
  return path.split(path.startsWith("/") ? "/" : /[/\\]/);
}

/** 路径的显示用拆分：文件名，以及相对工作区的目录（不在工作区里就给完整目录） */
export function splitPath(path: string, root?: string | null): { name: string; dir: string } {
  const parts = pathSegments(path);
  const name = parts.pop() || path;
  const rootParts = root ? pathSegments(root).filter(Boolean) : [];
  const dirParts = parts.filter(Boolean);
  const inside = rootParts.length > 0 && rootParts.every((part, i) => dirParts[i] === part);
  return { name, dir: inside ? dirParts.slice(rootParts.length).join("/") : parts.join("/") };
}

/**
 * 模型给的路径常是相对的，按工作区根解析；绝对路径（含 Windows 盘符）原样返回。
 * 执行工具和界面上的显示都用它：两处各算各的，确认时看到的就可能不是真正执行的位置。
 */
export function resolveWorkspacePath(path: string, root: string | null | undefined): string {
  if (!root) return path;
  if (!path) return root;
  if (path.startsWith("/") || /^[a-zA-Z]:[/\\]/.test(path)) return path;
  return `${root}/${path}`.replace(/\\/g, "/");
}
