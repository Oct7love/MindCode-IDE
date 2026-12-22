import { beforeEach, describe, expect, it } from "vitest";
import {
  countProblems,
  toProblems,
  useMarkerStore,
  type MarkerLike,
} from "../../../renderer/stores/useMarkerStore";

const marker = (uri: string, severity: number, line: number, message = "m"): MarkerLike => ({
  resource: { toString: () => uri },
  severity,
  message,
  startLineNumber: line,
  startColumn: 3,
  source: "ts",
});

const PATHS: Record<string, string> = {
  "inmemory://model/1": "/ws/src/index.ts",
  "inmemory://model/2": "/ws/src/utils/greet.ts",
};
const pathOf = (uri: string): string | undefined => PATHS[uri];

describe("toProblems", () => {
  it("按 Monaco 的严重级别转换：8 错误、4 警告、2 信息；1（提示）不列出", () => {
    const problems = toProblems(
      [
        marker("inmemory://model/1", 8, 4, "类型不匹配"),
        marker("inmemory://model/1", 4, 9),
        marker("inmemory://model/1", 2, 12),
        marker("inmemory://model/1", 1, 20),
      ],
      pathOf,
    );
    expect(problems.map((p) => p.severity)).toEqual(["error", "warning", "info"]);
    expect(problems[0]).toEqual({
      file: "/ws/src/index.ts",
      severity: "error",
      message: "类型不匹配",
      line: 4,
      column: 3,
      source: "ts",
    });
  });

  it("对应不到已打开文件的诊断不列出", () => {
    expect(toProblems([marker("inmemory://model/99", 8, 1)], pathOf)).toEqual([]);
  });

  it("同一个文件里按行号排序，文件之间保持出现的先后", () => {
    const problems = toProblems(
      [
        marker("inmemory://model/2", 4, 30),
        marker("inmemory://model/1", 8, 7),
        marker("inmemory://model/2", 8, 2),
      ],
      pathOf,
    );
    expect(problems.map((p) => [p.file, p.line])).toEqual([
      ["/ws/src/utils/greet.ts", 2],
      ["/ws/src/utils/greet.ts", 30],
      ["/ws/src/index.ts", 7],
    ]);
  });
});

describe("countProblems", () => {
  it("只数错误与警告", () => {
    expect(
      countProblems([
        { severity: "error" },
        { severity: "error" },
        { severity: "warning" },
        { severity: "info" },
      ]),
    ).toEqual({ errors: 2, warnings: 1 });
  });

  it("没有诊断时全为 0", () => {
    expect(countProblems([])).toEqual({ errors: 0, warnings: 0 });
  });
});

describe("useMarkerStore", () => {
  beforeEach(() => useMarkerStore.setState({ problems: [], errors: 0, warnings: 0 }));

  it("setProblems 同时更新列表和计数，两者不会不一致", () => {
    const problems = toProblems(
      [marker("inmemory://model/1", 8, 1), marker("inmemory://model/2", 4, 2)],
      pathOf,
    );
    useMarkerStore.getState().setProblems(problems);
    expect(useMarkerStore.getState().problems).toEqual(problems);
    expect(useMarkerStore.getState().errors).toBe(1);
    expect(useMarkerStore.getState().warnings).toBe(1);
  });
});
