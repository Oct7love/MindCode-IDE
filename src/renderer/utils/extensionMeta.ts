/** 扩展列表里那一行次要信息的文字格式 */

/** 下载量：一万以上以“万”为单位（5000000 → “500 万”） */
export function formatDownloads(count: number): string {
  if (count < 10000) return String(count);
  const wan = count / 10000;
  return `${wan >= 100 ? Math.round(wan) : Number(wan.toFixed(1))} 万`;
}

export function extensionMeta(ext: { downloads: number; rating: number }): string {
  return `下载 ${formatDownloads(ext.downloads)} · 评分 ${ext.rating.toFixed(1)}`;
}

/** 卡片上显示的标签：去掉打包工具自动加的内部标签（`__web_extension`、`__ext_vue` 之类），最多三个 */
export function visibleTags(tags: string[]): string[] {
  return tags.filter((tag) => !tag.startsWith("__")).slice(0, 3);
}
