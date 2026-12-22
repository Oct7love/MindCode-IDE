/**
 * 两份文本之间新增 / 删除了多少行，用于“待确认的修改”卡片上的 +N / -N。
 */
export interface LineChanges {
  added: number;
  removed: number;
}

/** 超过这个行数（去掉首尾相同部分之后）就不做精确比较，改用估算，避免卡住界面 */
const EXACT_LIMIT = 5000;

function toLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** 最长公共子序列的长度（两行滚动数组） */
function lcsLength(a: string[], b: string[]): number {
  let prev = new Uint32Array(b.length + 1);
  let curr = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      curr[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1]);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

/** 估算：把两边当成“行的多重集合”求差。行被移动时会少算，但不会卡 */
function estimate(a: string[], b: string[]): LineChanges {
  const counts = new Map<string, number>();
  for (const line of a) counts.set(line, (counts.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of b) {
    const left = counts.get(line) ?? 0;
    if (left > 0) counts.set(line, left - 1);
    else added++;
  }
  let removed = 0;
  for (const left of counts.values()) removed += left;
  return { added, removed };
}

export function countLineChanges(before: string, after: string): LineChanges {
  let a = toLines(before);
  let b = toLines(after);

  // 首尾相同的部分不参与比较
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end++;
  }
  a = a.slice(start, a.length - end);
  b = b.slice(start, b.length - end);

  if (a.length === 0 || b.length === 0) return { added: b.length, removed: a.length };
  if (a.length > EXACT_LIMIT || b.length > EXACT_LIMIT) return estimate(a, b);

  const common = lcsLength(a, b);
  return { added: b.length - common, removed: a.length - common };
}
