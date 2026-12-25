/**
 * 逐行差异。AI 面板的差异块、写文件前的确认、行内 AI 编辑和多文件重构共用。
 */
export interface DiffLine {
  type: "unchanged" | "added" | "removed";
  text: string;
  /** 在旧内容里的行号；新增的行没有 */
  oldLine?: number;
  /** 在新内容里的行号；删除的行没有 */
  newLine?: number;
}

/** 收起的一段没改的行 */
export interface DiffFold {
  type: "fold";
  lines: DiffLine[];
}

/** 差异多到这个程度就不再逐行比对，直接当成整段替换 */
const MAX_EDITS = 2000;

/** 按行拆开。换行符的种类、末尾有没有换行都不算内容 */
function toLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Myers 差异算法：返回 a 里被删掉的下标和 b 里新增的下标；差异超过 MAX_EDITS 处时返回 null。
 * trace[d] 是走第 d 步之前各条对角线（-d..d）上到达的最远位置，回溯时用它还原路径。
 */
function findEdits(a: string[], b: string[]): { removed: Set<number>; added: Set<number> } | null {
  const limit = Math.min(a.length + b.length, MAX_EDITS);
  const reach = new Int32Array(2 * limit + 2);
  const trace: Int32Array[] = [];

  for (let d = 0; d <= limit; d++) {
    trace.push(reach.slice(limit - d, limit + d + 1));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && reach[limit + k - 1] < reach[limit + k + 1]);
      let x = down ? reach[limit + k + 1] : reach[limit + k - 1] + 1;
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) {
        x++;
        y++;
      }
      reach[limit + k] = x;
      if (x >= a.length && y >= b.length) return backtrack(trace, a.length, b.length);
    }
  }
  return null;
}

function backtrack(
  trace: Int32Array[],
  endX: number,
  endY: number,
): { removed: Set<number>; added: Set<number> } {
  const removed = new Set<number>();
  const added = new Set<number>();
  let x = endX;
  let y = endY;
  for (let d = trace.length - 1; d > 0; d--) {
    const before = trace[d];
    const k = x - y;
    const down = k === -d || (k !== d && before[k - 1 + d] < before[k + 1 + d]);
    const prevK = down ? k + 1 : k - 1;
    const prevX = before[prevK + d];
    const prevY = prevX - prevK;
    if (down) added.add(prevY);
    else removed.add(prevX);
    x = prevX;
    y = prevY;
  }
  return { removed, added };
}

export function diffLines(before: string, after: string): DiffLine[] {
  const a = toLines(before);
  const b = toLines(after);

  // 首尾相同的部分不参与比对：改动通常只在文件中间的一小段
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const edits = findEdits(a.slice(start, endA), b.slice(start, endB));
  const isRemoved = (i: number): boolean =>
    i >= start && i < endA && (edits === null || edits.removed.has(i - start));
  const isAdded = (j: number): boolean =>
    j >= start && j < endB && (edits === null || edits.added.has(j - start));

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    // 一处改动里先列完删除的，再列新增的，不交错
    const from = i;
    const to = j;
    while (i < a.length && isRemoved(i)) i++;
    while (j < b.length && isAdded(j)) j++;
    for (let n = from; n < i; n++) lines.push({ type: "removed", text: a[n], oldLine: n + 1 });
    for (let n = to; n < j; n++) lines.push({ type: "added", text: b[n], newLine: n + 1 });
    if (i === from && j === to) {
      lines.push({ type: "unchanged", text: b[j], oldLine: i + 1, newLine: j + 1 });
      i++;
      j++;
    }
  }
  return lines;
}

/**
 * 收起离改动较远的行：每处改动前后各留 context 行；只会藏起不到 minHidden 行时不收，
 * 折叠行本身就要占一行多的高度。
 */
export function foldUnchanged(
  lines: DiffLine[],
  context = 3,
  minHidden = 4,
): (DiffLine | DiffFold)[] {
  const result: (DiffLine | DiffFold)[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].type !== "unchanged") {
      result.push(lines[i]);
      i++;
      continue;
    }
    let end = i;
    while (end < lines.length && lines[end].type === "unchanged") end++;
    // 文件开头的一段前面没有改动、结尾的一段后面没有改动，那一侧不用留上下文
    const from = i === 0 ? i : Math.min(end, i + context);
    const to = end === lines.length ? end : Math.max(from, end - context);
    if (to - from >= minHidden) {
      result.push(...lines.slice(i, from), { type: "fold", lines: lines.slice(from, to) });
      result.push(...lines.slice(to, end));
    } else {
      result.push(...lines.slice(i, end));
    }
    i = end;
  }
  return result;
}
