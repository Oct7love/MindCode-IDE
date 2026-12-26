/**
 * DiffView - 逐行差异。没改的部分收成一行，点开才显示；整块一起横向滚动，滚动条一直看得见。
 */
import React, { memo, useMemo, useState } from "react";
import { diffLines, foldUnchanged, type DiffFold, type DiffLine } from "../../utils/lineDiff";
import { revealHidden } from "../../utils/revealHidden";
import { McIcons } from "../McIcons";
import "./DiffView.css";

/** 一次最多画这么多行，其余点了再画（新增一个几千行的文件时） */
const PAGE = 1000;

const SIGNS: Record<DiffLine["type"], string> = { unchanged: " ", added: "+", removed: "-" };

interface DiffViewProps {
  before: string;
  after: string;
  view?: "unified" | "split";
  /** 超过这个高度在内部滚动；不给就由外层决定 */
  maxHeight?: number;
  /** 比较的是文件里的一段时，这一段从第几行开始 */
  firstLine?: number;
}

/** 分栏里的一行：两侧各一行，缺的一侧留空 */
interface Pair {
  type: "pair";
  left?: DiffLine;
  right?: DiffLine;
}

function toPairs(rows: (DiffLine | DiffFold)[]): (Pair | DiffFold)[] {
  const result: (Pair | DiffFold)[] = [];
  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    if (row.type === "fold") {
      result.push(row);
      i++;
    } else if (row.type === "unchanged") {
      result.push({ type: "pair", left: row, right: row });
      i++;
    } else {
      const removed: DiffLine[] = [];
      const added: DiffLine[] = [];
      for (; i < rows.length; i++) {
        const next = rows[i];
        if (next.type === "removed") removed.push(next);
        else if (next.type === "added") added.push(next);
        else break;
      }
      for (let n = 0; n < Math.max(removed.length, added.length); n++) {
        result.push({ type: "pair", left: removed[n], right: added[n] });
      }
    }
  }
  return result;
}

const Row: React.FC<{ line?: DiffLine; number?: number }> = ({ line, number }) => (
  <div className="diff-row" data-type={line?.type ?? "blank"}>
    <span className="diff-gutter">
      <span className="diff-num">{number ?? ""}</span>
      <span className="diff-sign">{line ? SIGNS[line.type] : ""}</span>
    </span>
    <span className="diff-text">{revealHidden(line?.text ?? "")}</span>
  </div>
);

const Fold: React.FC<{ fold: DiffFold; onOpen: () => void }> = ({ fold, onOpen }) => (
  <button type="button" className="diff-fold" title="点击展开" onClick={onOpen}>
    <span className="diff-fold-label">
      <McIcons.Unfold size={12} />
      已隐藏 {fold.lines.length} 行未改动代码
    </span>
  </button>
);

export const DiffView: React.FC<DiffViewProps> = memo(
  ({ before, after, view = "unified", maxHeight, firstLine = 1 }) => {
    const lines = useMemo(() => diffLines(before, after), [before, after]);
    const folded = useMemo(() => foldUnchanged(lines), [lines]);
    /** 点开了的折叠段。按对象记：内容一换就是新的对象，之前点开的自然不会套用过去 */
    const [opened, setOpened] = useState<ReadonlySet<DiffFold>>(new Set());
    const [limit, setLimit] = useState(PAGE);

    if (lines.every((line) => line.type === "unchanged")) {
      return <div className="diff-empty">没有差异</div>;
    }

    const open = (fold: DiffFold): void => setOpened((prev) => new Set(prev).add(fold));
    const rows = folded.flatMap((row): (DiffLine | DiffFold)[] =>
      row.type === "fold" && opened.has(row) ? row.lines : [row],
    );
    const pairs = view === "split" ? toPairs(rows) : [];
    const total = view === "split" ? pairs.length : rows.length;

    const inFile = (line?: number): number | undefined => line && line + firstLine - 1;

    const side = (which: "left" | "right"): React.ReactElement => (
      <div className="diff-side mc-scroll">
        <div className="diff-rows">
          {pairs.slice(0, limit).map((row, i) => {
            if (row.type === "fold") return <Fold key={i} fold={row} onOpen={() => open(row)} />;
            const line = row[which];
            const number = which === "left" ? line?.oldLine : line?.newLine;
            return <Row key={i} line={line} number={inFile(number)} />;
          })}
        </div>
      </div>
    );

    // 行号列的宽度按最大行号的位数定，每一行才对得齐
    const lastLine = lines.reduce((max, l) => Math.max(max, l.oldLine ?? 0, l.newLine ?? 0), 0);
    const digits = String(inFile(lastLine)).length;
    const style = { maxHeight, "--diff-digits": digits } as React.CSSProperties;

    return (
      <div className={`diff-view diff-view--${view} mc-scroll`} style={style}>
        {view === "split" ? (
          <>
            {side("left")}
            {side("right")}
          </>
        ) : (
          <div className="diff-rows">
            {rows
              .slice(0, limit)
              .map((row, i) =>
                row.type === "fold" ? (
                  <Fold key={i} fold={row} onOpen={() => open(row)} />
                ) : (
                  <Row key={i} line={row} number={inFile(row.newLine ?? row.oldLine)} />
                ),
              )}
          </div>
        )}
        {total > limit && (
          <button type="button" className="diff-more" onClick={() => setLimit(total)}>
            显示其余 {total - limit} 行
          </button>
        )}
      </div>
    );
  },
);

DiffView.displayName = "DiffView";

/** 增删行数，例如 +5 -2 */
export const DiffStat: React.FC<{ added: number; removed: number }> = ({ added, removed }) => (
  <span className="diff-stat">
    {added > 0 && <span className="diff-stat-added">+{added}</span>}
    {removed > 0 && <span className="diff-stat-removed">-{removed}</span>}
  </span>
);
