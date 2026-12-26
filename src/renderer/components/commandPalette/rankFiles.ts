/**
 * 按名称搜索文件时的匹配与排序。
 * 文件名开头匹配 > 文件名包含 > 路径包含 > 路径里按顺序出现各字符；匹配不上的不返回。
 */
import type { FileListEntry } from "@shared/types/ipc";

function isSubsequence(needle: string, haystack: string): boolean {
  let index = 0;
  for (const ch of haystack) {
    if (ch === needle[index]) index++;
    if (index === needle.length) return true;
  }
  return needle.length === 0;
}

function score(file: FileListEntry, query: string): number | null {
  const name = file.name.toLowerCase();
  const path = file.relativePath.toLowerCase();
  if (name.startsWith(query)) return 1;
  if (name.includes(query)) return 2;
  if (path.includes(query)) return 3;
  if (isSubsequence(query, path)) return 4;
  return null;
}

export function rankFiles(files: FileListEntry[], query: string, limit: number): FileListEntry[] {
  const q = query.trim().toLowerCase();
  const byPath = (a: FileListEntry, b: FileListEntry): number =>
    a.relativePath.localeCompare(b.relativePath);
  if (!q) return [...files].sort(byPath).slice(0, limit);

  const matched: { file: FileListEntry; rank: number }[] = [];
  for (const file of files) {
    const rank = score(file, q);
    if (rank !== null) matched.push({ file, rank });
  }
  return matched
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.file.relativePath.length - b.file.relativePath.length ||
        byPath(a.file, b.file),
    )
    .slice(0, limit)
    .map((entry) => entry.file);
}
