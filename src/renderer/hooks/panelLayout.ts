/**
 * 面板布局规则（纯函数）。
 *
 * 输入是用户的意图（想开哪一侧、想要多宽）和窗口宽度，输出是实际显示什么、各占多宽。
 * 结果只取决于入参，不记历史：窗口变宽后被让出的一侧自然回来，用户手动关掉的不会回来。
 * 不变量：窗口宽度不小于 800 时，编辑器不低于 480px。
 */

export const DRAWER_BREAKPOINT = 900;

export const LAYOUT = {
  activityBar: 44,
  editorMin: 480,
  explorer: { default: 228, min: 180, max: 360 },
  ai: { default: 368, min: 320, max: 520 },
} as const;

export type Side = "explorer" | "ai";

export interface LayoutIntent {
  windowWidth: number;
  /** 用户想要资源管理器开着 */
  explorerOpen: boolean;
  /** 用户想要 AI 面板开着 */
  aiOpen: boolean;
  /** 用户设定的宽度 */
  explorerWidth: number;
  aiWidth: number;
  /** 最近一次由用户主动打开的一侧；放不下时它优先 */
  lastOpened: Side | null;
}

export interface LayoutResult {
  explorerVisible: boolean;
  aiVisible: boolean;
  explorerWidth: number;
  aiWidth: number;
  editorWidth: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** 两侧面板一共能占的宽度 */
function roomFor(windowWidth: number): number {
  return windowWidth - LAYOUT.activityBar - LAYOUT.editorMin;
}

export function resolveLayout(intent: LayoutIntent): LayoutResult {
  const room = roomFor(intent.windowWidth);
  let explorerWidth = clamp(intent.explorerWidth, LAYOUT.explorer.min, LAYOUT.explorer.max);
  let aiWidth = clamp(intent.aiWidth, LAYOUT.ai.min, LAYOUT.ai.max);
  let explorerVisible = intent.explorerOpen;
  let aiVisible = intent.aiOpen;

  const drawer = intent.windowWidth <= DRAWER_BREAKPOINT;
  if (drawer) {
    explorerVisible = explorerVisible && intent.lastOpened === "explorer";
    aiVisible = aiVisible && intent.lastOpened === "ai";
  } else if (explorerVisible && aiVisible && room >= LAYOUT.explorer.min + LAYOUT.ai.min) {
    // 中等宽度先压缩两翼，1024px 时仍可容纳 180 + 480 + 320。
    explorerWidth = Math.max(LAYOUT.explorer.min, Math.min(explorerWidth, room - aiWidth));
    aiWidth = Math.min(aiWidth, room - explorerWidth);
  } else if (explorerVisible && aiVisible && explorerWidth + aiWidth > room) {
    // 放不下两侧：让出一侧。默认让出资源管理器，除非它是用户刚主动打开的。
    if (intent.lastOpened === "explorer") aiVisible = false;
    else explorerVisible = false;
  }

  // 只剩一侧仍放不下时压窄它，但不低于它的最小宽度
  if (explorerVisible && !aiVisible) {
    explorerWidth = Math.max(LAYOUT.explorer.min, Math.min(explorerWidth, room));
  }
  if (aiVisible && !explorerVisible && !drawer) {
    aiWidth = Math.max(LAYOUT.ai.min, Math.min(aiWidth, room));
  }

  const used = (explorerVisible ? explorerWidth : 0) + (aiVisible && !drawer ? aiWidth : 0);
  return {
    explorerVisible,
    aiVisible,
    explorerWidth,
    aiWidth,
    editorWidth: intent.windowWidth - LAYOUT.activityBar - used,
  };
}

/** 拖拽某一侧时允许的最大宽度：给编辑器和另一侧（若可见）留出位置 */
export function maxDragWidth(side: Side, intent: LayoutIntent): number {
  if (intent.windowWidth <= DRAWER_BREAKPOINT) {
    return side === "ai"
      ? LAYOUT.ai.max
      : clamp(roomFor(intent.windowWidth), LAYOUT.explorer.min, LAYOUT.explorer.max);
  }
  const current = resolveLayout(intent);
  const range = LAYOUT[side];
  const other =
    side === "explorer"
      ? current.aiVisible
        ? current.aiWidth
        : 0
      : current.explorerVisible
        ? current.explorerWidth
        : 0;
  return Math.max(range.min, Math.min(range.max, roomFor(intent.windowWidth) - other));
}
