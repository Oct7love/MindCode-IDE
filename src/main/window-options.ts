/**
 * 主窗口的标题栏相关参数。
 * 渲染进程自绘 36px 标题栏：macOS 保留系统红绿灯，其余平台由 TitleBar 组件画窗口按钮。
 */
import type { BrowserWindowConstructorOptions } from "electron";

/** 与渲染进程 tokens.css 的 --mc-bg-app 一致（有测试核对），页面加载前窗口不闪色 */
export const WINDOW_BACKGROUND = "#0B0C0E";

type TitleBarOptions = Pick<
  BrowserWindowConstructorOptions,
  "frame" | "titleBarStyle" | "trafficLightPosition" | "backgroundColor"
>;

export function titleBarOptions(platform: NodeJS.Platform): TitleBarOptions {
  const options: TitleBarOptions = {
    frame: false,
    titleBarStyle: "hidden",
    backgroundColor: WINDOW_BACKGROUND,
  };
  // 红绿灯高约 14px，y=11 让它落在 36px 标题栏的垂直中线上
  if (platform === "darwin") options.trafficLightPosition = { x: 12, y: 11 };
  return options;
}
