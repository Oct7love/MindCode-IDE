/**
 * 预加载工具
 * 在空闲时预加载组件,优化性能
 */

/**
 * 预加载关键组件
 */
export function preloadCriticalComponents() {
  if (typeof window === "undefined") return;

  const preload = () => {
    // 预加载常用组件
    import("../components/GitPanel").catch(() => {});
    import("../components/PluginPanel").catch(() => {});
  };

  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(preload, { timeout: 2000 });
  } else {
    setTimeout(preload, 1000);
  }
}
