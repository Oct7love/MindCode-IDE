/**
 * 路径的显示用拆分：文件名，以及相对工作区的目录（不在工作区里就给完整目录）。
 * 同时认 / 与 \，Windows 路径也适用。
 */
export function splitPath(path: string, root?: string | null): { name: string; dir: string } {
  const parts = path.split(/[/\\]/);
  const name = parts.pop() || path;
  const rootParts = root ? root.split(/[/\\]/).filter(Boolean) : [];
  const dirParts = parts.filter(Boolean);
  const inside = rootParts.length > 0 && rootParts.every((part, i) => dirParts[i] === part);
  return { name, dir: inside ? dirParts.slice(rootParts.length).join("/") : parts.join("/") };
}
