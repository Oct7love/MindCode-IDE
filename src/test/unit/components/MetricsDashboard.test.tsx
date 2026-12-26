/** 底部“性能”页：紧凑的指标行，中文名称；异常才标出来，而且不只靠颜色 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MetricsDashboard } from "../../../renderer/components/MetricsDashboard";
import { readText } from "../styles/css-helpers";

const MB = 1024 * 1024;
const stats = {
  system: {
    memoryRss: 120 * MB,
    heapUsed: 30 * MB,
    heapTotal: 40 * MB,
    external: 0,
    osTotalMem: 16 * 1024 * MB,
    osFreeMem: 4 * 1024 * MB,
    uptime: 3725,
    cpuUser: 0,
    cpuSystem: 0,
    platform: "darwin",
    nodeVersion: "v20",
  },
  ai: {
    totalRequests: 4,
    completedRequests: 3,
    failedRequests: 1,
    avgLatency: 1200,
    queueLength: 0,
    p50Latency: 900,
    p95Latency: 6000,
    p99Latency: 6200,
    latencyHistory: [80, 900, 1500, 6200],
  },
  startup: {
    marks: { main_start: 0, app_ready: 420, providers_init_end: 900 },
    measures: {},
    totalMs: 9000,
  },
  cache: { size: 0, hotPatterns: 0 },
};
const getStats = vi.fn();

const row = (name: string): HTMLElement =>
  screen.getByText(name).closest(".metric-row") as HTMLElement;
const value = (name: string): string => row(name).querySelector(".metric-value")?.textContent ?? "";

beforeEach(() => {
  getStats.mockReset().mockResolvedValue(stats);
  vi.stubGlobal("mindcode", { dashboard: { getStats } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MetricsDashboard", () => {
  it("概览分三列，每项一行，名称是中文，没有大写英文标签和进度条", async () => {
    const { container } = render(<MetricsDashboard />);
    await screen.findByText("主进程内存");
    const titles = [...container.querySelectorAll(".metric-column h3")].map((h) => h.textContent);
    expect(titles).toEqual(["资源", "AI 请求", "启动"]);
    expect(value("主进程内存")).toBe("120.0 MB");
    // macOS 报的空闲内存不含缓存，占用率总是接近 100%，放在这里只会误导
    expect(screen.queryByText(/系统内存/)).toBeNull();
    expect(value("运行时间")).toBe("1 小时 2 分");
    expect(value("平均耗时")).toBe("1.20 秒");
    expect(container.textContent).not.toMatch(/Renderer|FPS|Heap|OS Mem|RSS|Dashboard/);
  });

  it("补全没有开放时不显示它的缓存；AI 成功率归在 AI 请求里", async () => {
    render(<MetricsDashboard />);
    await screen.findByText("主进程内存");
    expect(screen.queryByText(/缓存/)).toBeNull();
    expect(row("成功率").closest(".metric-column")?.querySelector("h3")?.textContent).toBe(
      "AI 请求",
    );
    expect(value("成功率")).toBe("75%");
  });

  it("正常的不加标记；偏高的除了颜色还有文字", async () => {
    render(<MetricsDashboard />);
    await screen.findByText("主进程内存");
    expect(row("平均耗时").querySelector(".metric-flag")).toBeNull();
    expect(row("应用就绪").querySelector(".metric-flag")).toBeNull();
    expect(within(row("成功率")).getByText("过低")).toBeTruthy();
    expect(row("成功率").dataset.level).toBe("bad");
    expect(within(row("P95 耗时")).getByText("偏慢")).toBeTruthy();
  });

  it("启动耗时用真实记录的阶段，不用会随运行时间一直变大的 totalMs", async () => {
    render(<MetricsDashboard />);
    await screen.findByText("主进程内存");
    expect(value("应用就绪")).toBe("420 毫秒");
    expect(screen.queryByText("9.00 秒")).toBeNull();
  });

  it("还没有请求时写“—”，不写成 0 毫秒，也不判断快慢", async () => {
    getStats.mockResolvedValue({
      ...stats,
      ai: {
        ...stats.ai,
        totalRequests: 0,
        completedRequests: 0,
        failedRequests: 0,
        avgLatency: 0,
        p95Latency: 0,
        latencyHistory: [],
      },
    });
    render(<MetricsDashboard />);
    await screen.findByText("主进程内存");
    for (const name of ["平均耗时", "P95 耗时", "成功率"]) expect(value(name), name).toBe("—");
    fireEvent.click(screen.getByRole("button", { name: "AI 请求" }));
    expect(screen.getByText("还没有 AI 请求")).toBeTruthy();
  });

  it("分类用公共的筛选按钮；AI 请求页的分布图每根柱子写着数量，趋势图有文字说明", async () => {
    const { container } = render(<MetricsDashboard />);
    const ai = await screen.findByRole("button", { name: "AI 请求" });
    expect(ai.classList.contains("mc-filter")).toBe(true);
    fireEvent.click(ai);
    expect(ai.getAttribute("aria-pressed")).toBe("true");
    const bars = [...container.querySelectorAll(".metric-bar")].map((b) => b.textContent);
    expect(bars).toEqual([
      "1<0.1 秒",
      "0<0.5 秒",
      "1<1 秒",
      "1<2 秒",
      "0<5 秒",
      "1<10 秒",
      "0≥10 秒",
    ]);
    expect(screen.getByRole("img", { name: /最近 4 次.*最慢 6.20 秒/ })).toBeTruthy();
  });

  it("启动页按先后列出各个阶段的中文名称", async () => {
    const { container } = render(<MetricsDashboard />);
    fireEvent.click(await screen.findByRole("button", { name: "启动" }));
    expect([...container.querySelectorAll(".metric-name")].map((n) => n.textContent)).toEqual([
      "主进程开始运行",
      "应用就绪",
      "AI 供应商初始化完成",
    ]);
  });

  it("读取失败时说明原因，可以重试", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    getStats.mockRejectedValue(new Error("通道不存在"));
    render(<MetricsDashboard />);
    expect((await screen.findByRole("alert")).textContent).toContain("通道不存在");
    getStats.mockResolvedValue(stats);
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("主进程内存")).toBeTruthy();
  });

  it("样式只用变量", () => {
    const css = readText("src/renderer/components/MetricsDashboard.css");
    expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]);
  });
});
