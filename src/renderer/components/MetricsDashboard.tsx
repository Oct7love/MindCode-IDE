/**
 * MetricsDashboard - 底部“性能”页：资源、AI 请求、启动三组指标，每项一行。
 * 平时只有数字；超出正常范围的才标出来，颜色之外还写明“偏高”“偏慢”。
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardStats } from "@shared/types/ipc";
import { getRawErrorMessage } from "@shared/utils/errors";
import { isInlineCompletionAvailable } from "../../shared/models/catalog";
import "./MetricsDashboard.css";

type Section = "overview" | "ai" | "startup";
type Level = "warn" | "bad";

const REFRESH_INTERVAL = 3000;
const NONE = "—";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "overview", label: "概览" },
  { id: "ai", label: "AI 请求" },
  { id: "startup", label: "启动" },
];

/** 主进程记录的启动阶段；没列出来的按原名显示 */
const STAGES: Record<string, string> = {
  main_start: "主进程开始运行",
  app_ready: "应用就绪",
  providers_init_start: "AI 供应商开始初始化",
  providers_init_end: "AI 供应商初始化完成",
  providers_preloaded: "AI 供应商预加载完成",
  connections_warmed: "AI 连接预热完成",
};

/** 分布图的分组上限（毫秒）与标签 */
const BUCKETS: { below: number; label: string }[] = [
  { below: 100, label: "<0.1 秒" },
  { below: 500, label: "<0.5 秒" },
  { below: 1000, label: "<1 秒" },
  { below: 2000, label: "<2 秒" },
  { below: 5000, label: "<5 秒" },
  { below: 10000, label: "<10 秒" },
  { below: Infinity, label: "≥10 秒" },
];

function formatBytes(bytes: number): string {
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

function formatMs(ms: number): string {
  return ms < 1000 ? `${ms.toFixed(0)} 毫秒` : `${(ms / 1000).toFixed(2)} 秒`;
}

function formatUptime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  return minutes > 0 ? `${minutes} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
}

/** 数值越大越不好时用 */
function levelOf(value: number, warnAt: number, badAt: number): Level | undefined {
  if (value >= badAt) return "bad";
  return value >= warnAt ? "warn" : undefined;
}

interface MetricProps {
  name: string;
  value: string;
  note?: string;
  level?: Level;
  /** 超出范围时写什么，例如 高 → “偏高 / 过高” */
  word?: "高" | "慢" | "低";
}

const Metric: React.FC<MetricProps> = ({ name, value, note, level, word = "高" }) => (
  <div className="metric-row" data-level={level}>
    <span className="metric-name">{name}</span>
    {level && <span className="metric-flag">{`${level === "bad" ? "过" : "偏"}${word}`}</span>}
    <span className="metric-value">{value}</span>
    {note && <span className="metric-note">{note}</span>}
  </div>
);

const Column: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="metric-column">
    <h3>{title}</h3>
    {children}
  </section>
);

/** 最近几次请求的耗时走势；准确的数写在旁边的文字里 */
const Trend: React.FC<{ data: number[] }> = ({ data }) => {
  const [width, height] = [240, 40];
  const max = Math.max(...data, 1);
  const x = (i: number): number => (data.length === 1 ? width : (i / (data.length - 1)) * width);
  const y = (v: number): number => height - 3 - (v / max) * (height - 6);
  const last = data[data.length - 1];
  const summary = `最近 ${data.length} 次，最新 ${formatMs(last)}，最慢 ${formatMs(max)}`;
  return (
    <figure className="metric-figure">
      <svg
        role="img"
        aria-label={`耗时走势：${summary}`}
        viewBox={`0 0 ${width + 6} ${height}`}
        width={width + 6}
        height={height}
      >
        <polyline points={data.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
        <circle cx={x(data.length - 1)} cy={y(last)} r={3} />
      </svg>
      <figcaption>{summary}</figcaption>
    </figure>
  );
};

/** 耗时分布：一种颜色，数量写在柱子上 */
const Distribution: React.FC<{ data: number[] }> = ({ data }) => {
  const counts = BUCKETS.map(({ below }, i) => {
    const from = i === 0 ? 0 : BUCKETS[i - 1].below;
    return data.filter((v) => v >= from && v < below).length;
  });
  const max = Math.max(...counts, 1);
  return (
    <div className="metric-bars" role="group" aria-label="耗时分布">
      {BUCKETS.map(({ label }, i) => (
        <div key={label} className="metric-bar">
          <span className="metric-bar-count">{counts[i]}</span>
          <span className="metric-bar-fill" style={{ height: (counts[i] / max) * 44 }} />
          <span className="metric-bar-label">{label}</span>
        </div>
      ))}
    </div>
  );
};

/** 界面自己的帧率和内存 */
function useRendererMetrics(): { fps: number; memory: number } {
  const [fps, setFps] = useState(0);
  const [memory, setMemory] = useState(0);
  const frames = useRef({ count: 0, since: performance.now() });

  useEffect(() => {
    let id = 0;
    const tick = (): void => {
      const now = performance.now();
      const current = frames.current;
      current.count++;
      if (now - current.since >= 1000) {
        setFps(Math.round((current.count * 1000) / (now - current.since)));
        frames.current = { count: 0, since: now };
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const update = (): void => {
      // Chromium 私有的 performance.memory，lib.dom 没有声明
      const { memory: heap } = performance as Performance & { memory?: { usedJSHeapSize: number } };
      if (heap) setMemory(heap.usedJSHeapSize);
    };
    update();
    const timer = setInterval(update, REFRESH_INTERVAL);
    return () => clearInterval(timer);
  }, []);

  return { fps, memory };
}

export const MetricsDashboard: React.FC = () => {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("overview");
  const renderer = useRendererMetrics();

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const data = await window.mindcode?.dashboard?.getStats();
      if (!data) return;
      setStats(data);
      setError(null);
    } catch (e: unknown) {
      setError(getRawErrorMessage(e) || "未知原因");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_INTERVAL);
    return () => clearInterval(timer);
  }, [refresh]);

  if (error) {
    return (
      <div className="metrics-state" role="alert">
        <span>读取性能数据失败：{error}</span>
        <button type="button" className="mc-button" onClick={() => void refresh()}>
          重试
        </button>
      </div>
    );
  }
  if (!stats) return <div className="metrics-state">正在读取…</div>;

  const { system, ai, startup, cache } = stats;
  const systemMemory = ((system.osTotalMem - system.osFreeMem) / system.osTotalMem) * 100;
  const finished = ai.completedRequests + ai.failedRequests;
  const successRate = finished > 0 ? (ai.completedRequests / finished) * 100 : null;
  const latency = (ms: number): string => (finished > 0 ? formatMs(ms) : NONE);
  const stages = Object.entries(startup.marks).sort(([, a], [, b]) => a - b);
  const readyAt = startup.marks.app_ready;

  const requestMetrics = (
    <>
      <Metric
        name="总数"
        value={`${ai.totalRequests}`}
        note={`成功 ${ai.completedRequests} · 失败 ${ai.failedRequests}`}
      />
      <Metric
        name="成功率"
        value={successRate === null ? NONE : `${successRate.toFixed(0)}%`}
        level={successRate === null ? undefined : levelOf(100 - successRate, 5, 20)}
        word="低"
      />
      <Metric
        name="平均耗时"
        value={latency(ai.avgLatency)}
        level={levelOf(ai.avgLatency, 3000, 10000)}
        word="慢"
      />
      <Metric
        name="P95 耗时"
        value={latency(ai.p95Latency)}
        level={levelOf(ai.p95Latency, 5000, 15000)}
        word="慢"
      />
    </>
  );

  return (
    <div className="metrics">
      <div className="metrics-toolbar">
        {SECTIONS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="mc-filter"
            aria-pressed={section === id}
            onClick={() => setSection(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="metrics-body">
        {section === "overview" && (
          <div className="metric-columns">
            <Column title="资源">
              <Metric
                name="界面帧率"
                value={renderer.fps > 0 ? `${renderer.fps}` : NONE}
                level={renderer.fps > 0 ? levelOf(60 - renderer.fps, 10, 30) : undefined}
                word="低"
              />
              <Metric name="界面内存" value={formatBytes(renderer.memory)} />
              <Metric
                name="主进程内存"
                value={formatBytes(system.memoryRss)}
                note={`堆 ${formatBytes(system.heapUsed)}`}
              />
              <Metric
                name="系统内存占用"
                value={`${systemMemory.toFixed(0)}%`}
                level={levelOf(systemMemory, 90, 97)}
              />
              <Metric name="运行时间" value={formatUptime(system.uptime)} />
            </Column>
            <Column title="AI 请求">{requestMetrics}</Column>
            {isInlineCompletionAvailable() && (
              <Column title="补全缓存">
                <Metric name="条目" value={`${cache.size}`} />
                <Metric name="热点模式" value={`${cache.hotPatterns}`} />
              </Column>
            )}
            <Column title="启动">
              {readyAt !== undefined && (
                <Metric
                  name={STAGES.app_ready}
                  value={formatMs(readyAt)}
                  level={levelOf(readyAt, 3000, 8000)}
                  word="慢"
                />
              )}
              {startup.marks.providers_init_end !== undefined && (
                <Metric
                  name={STAGES.providers_init_end}
                  value={formatMs(startup.marks.providers_init_end)}
                />
              )}
            </Column>
          </div>
        )}

        {section === "ai" &&
          (ai.latencyHistory.length === 0 ? (
            <p className="metrics-empty">还没有 AI 请求</p>
          ) : (
            <div className="metric-columns">
              <Column title="请求">
                {requestMetrics}
                <Metric name="排队" value={`${ai.queueLength}`} />
              </Column>
              <Column title="耗时走势">
                <Trend data={ai.latencyHistory} />
              </Column>
              <Column title="耗时分布">
                <Distribution data={ai.latencyHistory} />
              </Column>
            </div>
          ))}

        {section === "startup" && (
          <div className="metric-columns">
            <Column title="从启动开始计时">
              {stages.map(([name, ms]) => (
                <Metric key={name} name={STAGES[name] ?? name} value={formatMs(ms)} />
              ))}
            </Column>
          </div>
        )}
      </div>
    </div>
  );
};

export default MetricsDashboard;
