import { beforeEach, describe, expect, it } from "vitest";
import { countMarkers, useMarkerStore } from "../../../renderer/stores/useMarkerStore";

describe("countMarkers", () => {
  it("按 Monaco 的严重级别计数：8 是错误，4 是警告，其余不计", () => {
    expect(
      countMarkers([
        { severity: 8 },
        { severity: 8 },
        { severity: 4 },
        { severity: 2 },
        { severity: 1 },
      ]),
    ).toEqual({ errors: 2, warnings: 1 });
  });

  it("没有诊断时全为 0", () => {
    expect(countMarkers([])).toEqual({ errors: 0, warnings: 0 });
  });
});

describe("useMarkerStore", () => {
  beforeEach(() => useMarkerStore.setState({ errors: 0, warnings: 0 }));

  it("setCounts 更新错误与警告数", () => {
    useMarkerStore.getState().setCounts({ errors: 3, warnings: 5 });
    expect(useMarkerStore.getState().errors).toBe(3);
    expect(useMarkerStore.getState().warnings).toBe(5);
  });
});
