/** 一行最多显示这么多字，再长也看不到 */
const MAX_LENGTH = 160;

/**
 * 搜索结果的一行。侧栏只放得下二十来个字：命中靠后时从它前面几个字开始显示，
 * 前面还有内容用省略号表示，而且不从一个词的中间断开。
 */
export function excerpt(text: string, query: string, lead = 10): string {
  const hit = text.toLowerCase().indexOf(query.toLowerCase());
  let start = 0;
  if (hit > lead) {
    start = hit - lead;
    const before = text.slice(start, hit);
    const wordStart = before.search(/(?<=[^\w$])[\w$]/);
    if (wordStart > 0) start += wordStart;
    else if (/[\w$]/.test(text[start - 1])) start += /^[\w$]*/.exec(before)?.[0].length ?? 0;
  }
  const shown = text.slice(start, start + MAX_LENGTH - 1);
  return start > 0 ? `…${shown}` : shown;
}
