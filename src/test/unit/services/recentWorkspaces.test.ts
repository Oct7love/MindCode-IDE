import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatTimeAgo } from "../../../renderer/services/recentWorkspaces";

describe("formatTimeAgo", () => {
  const NOW = new Date("2026-12-22T12:00:00").getTime();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  const ago = (ms: number): string => formatTimeAgo(NOW - ms);
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it("用中文表达，不出现英文", () => {
    expect(ago(20_000)).toBe("刚刚");
    expect(ago(5 * MIN)).toBe("5 分钟前");
    expect(ago(3 * HOUR)).toBe("3 小时前");
    expect(ago(2 * DAY)).toBe("2 天前");
    for (const text of [ago(0), ago(5 * MIN), ago(3 * HOUR), ago(2 * DAY)]) {
      expect(text).not.toMatch(/ago|just now/);
    }
  });

  it("超过一周显示日期", () => {
    expect(ago(30 * DAY)).toMatch(/\d/);
    expect(ago(30 * DAY)).not.toMatch(/前|ago/);
  });
});
