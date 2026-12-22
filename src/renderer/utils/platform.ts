/**
 * 平台判断与快捷键显示。
 * 界面上出现的快捷键文字一律经过 formatShortcut，避免在 macOS 上写出 Ctrl+P。
 */

export type Platform = "mac" | "win" | "linux";

/** 认不出的 UA 按 Linux 处理：显示 Ctrl+…，渲染自绘窗口按钮 */
export function detectPlatform(userAgent: string): Platform {
  if (/Macintosh|Mac OS X/.test(userAgent)) return "mac";
  if (/Windows/i.test(userAgent)) return "win";
  return "linux";
}

export function getPlatform(): Platform {
  return detectPlatform(typeof navigator === "undefined" ? "" : navigator.userAgent);
}

/** 系统红绿灯在窗口左上角占的宽度（设备像素），标题栏左侧要让出来 */
const MAC_TRAFFIC_LIGHT_WIDTH = 72;

/**
 * macOS 标题栏左侧留白（CSS 像素）。红绿灯不随页面缩放变化，
 * 页面缩小时 CSS 像素变小，留白要相应加大，否则 Logo 会钻到红绿灯下面。
 *
 * 缩放比例必须来自 Electron（预加载脚本的 getZoomFactor）。不能用
 * outerWidth / innerWidth 推算：拖动窗口时这两个读数不同步，会算出错误的留白。
 */
export function macTrafficLightInset(zoomFactor: number | undefined): number {
  if (zoomFactor === undefined || !Number.isFinite(zoomFactor) || zoomFactor <= 0) {
    return MAC_TRAFFIC_LIGHT_WIDTH;
  }
  return Math.round(MAC_TRAFFIC_LIGHT_WIDTH / zoomFactor);
}

type Modifier = "Ctrl" | "Alt" | "Shift" | "Meta";

/** macOS 的书写顺序：⌃ ⌥ ⇧ ⌘ */
const MAC_ORDER: Modifier[] = ["Ctrl", "Alt", "Shift", "Meta"];
const MAC_SYMBOL: Record<Modifier, string> = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Meta: "⌘" };
const MAC_KEY: Record<string, string> = { Enter: "↵", Escape: "Esc", Backspace: "⌫" };
/** Windows / Linux 的书写顺序 */
const PC_ORDER: Modifier[] = ["Ctrl", "Alt", "Shift", "Meta"];

function toModifier(part: string, platform: Platform): Modifier | null {
  switch (part.toLowerCase()) {
    case "mod":
      return platform === "mac" ? "Meta" : "Ctrl";
    case "ctrl":
    case "control":
      return "Ctrl";
    case "alt":
    case "option":
      return "Alt";
    case "shift":
      return "Shift";
    case "meta":
    case "cmd":
    case "command":
      return "Meta";
    default:
      return null;
  }
}

/**
 * 把 "Mod+Shift+F" 这样的写法变成当前平台的显示文字。
 * Mod 在 macOS 上是 ⌘，在其他平台是 Ctrl。
 */
export function formatShortcut(shortcut: string, platform: Platform = getPlatform()): string {
  const parts = shortcut.split("+");
  const rawKey = parts.pop() ?? "";
  const modifiers = new Set<Modifier>();
  for (const part of parts) {
    const modifier = toModifier(part, platform);
    if (modifier) modifiers.add(modifier);
  }
  const key = rawKey.length === 1 ? rawKey.toUpperCase() : rawKey;

  if (platform === "mac") {
    const symbols = MAC_ORDER.filter((m) => modifiers.has(m)).map((m) => MAC_SYMBOL[m]);
    return symbols.join("") + (MAC_KEY[key] ?? key);
  }
  return [...PC_ORDER.filter((m) => modifiers.has(m)), key].join("+");
}
