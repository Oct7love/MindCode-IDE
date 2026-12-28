/**
 * usePanelLayout - 面板布局管理 Hook
 *
 * 保存用户对侧边栏、AI 面板的意图（开合、宽度），实际显示什么由 panelLayout.ts 的
 * resolveLayout 按窗口宽度算出；另外管理底部面板、Diff 面板 的开合与拖拽。
 */
import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import {
  DRAWER_BREAKPOINT,
  LAYOUT,
  maxDragWidth,
  resolveLayout,
  type LayoutIntent,
  type Side,
} from "./panelLayout";

interface DiffData {
  path: string;
  originalContent: string;
  modifiedContent: string;
  language?: string;
}

type PanelIntent = Omit<LayoutIntent, "windowWidth">;
type BoolUpdate = boolean | ((prev: boolean) => boolean);

const BOTTOM_PANEL_DEFAULT_HEIGHT = 250;
const BOTTOM_PANEL_MIN_HEIGHT = 100;
const BOTTOM_PANEL_MAX_HEIGHT = 600;
const DIFF_PANEL_DEFAULT_HEIGHT = 300;

const INITIAL_INTENT: PanelIntent = {
  explorerOpen: true,
  aiOpen: true,
  explorerWidth: LAYOUT.explorer.default,
  aiWidth: LAYOUT.ai.default,
  lastOpened: null,
};

/** 两侧都想开着、而且当前宽度放得下 */
function bothFit(intent: PanelIntent, windowWidth: number): boolean {
  const resolved = resolveLayout({ ...intent, lastOpened: null, windowWidth });
  return resolved.explorerVisible && resolved.aiVisible;
}

/**
 * 把“想让某一侧可见 / 不可见”落到意图上。
 * lastOpened 只在“打开这一侧时两侧放不下”的情况下记录：它表示冲突期间用户要的是哪一侧，
 * 放得下的时候没有冲突，不记录，之后窗口变窄仍按默认规则先让出资源管理器。
 */
function withSide(intent: PanelIntent, side: Side, update: BoolUpdate): PanelIntent {
  const windowWidth = window.innerWidth;
  const resolved = resolveLayout({ ...intent, windowWidth });
  const visible = side === "explorer" ? resolved.explorerVisible : resolved.aiVisible;
  const next = typeof update === "function" ? update(visible) : update;
  const openKey = side === "explorer" ? "explorerOpen" : "aiOpen";
  if (next) {
    const opened = { ...intent, [openKey]: true };
    if (visible) return opened;
    return { ...opened, lastOpened: bothFit(opened, windowWidth) ? null : side };
  }
  return {
    ...intent,
    [openKey]: false,
    lastOpened: intent.lastOpened === side ? null : intent.lastOpened,
  };
}

function sidebarDefault(workspace?: string | null): boolean {
  if (!workspace) return workspace === undefined;
  return localStorage.getItem("mindcode.sidebar:" + workspace) !== "closed";
}

export function usePanelLayout(workspace?: string | null) {
  // 侧边栏与 AI 面板：意图 + 窗口宽度 → 实际布局
  const [intent, setIntent] = useState<PanelIntent>(() => ({
    ...INITIAL_INTENT,
    explorerOpen: sidebarDefault(workspace),
  }));
  const previousWorkspace = useRef(workspace);
  useEffect(() => {
    if (previousWorkspace.current !== workspace) {
      previousWorkspace.current = workspace;
      const explorerOpen = sidebarDefault(workspace);
      setIntent((prev) => ({ ...prev, explorerOpen, lastOpened: null }));
    } else if (workspace) {
      localStorage.setItem(
        "mindcode.sidebar:" + workspace,
        intent.explorerOpen ? "open" : "closed",
      );
    }
  }, [workspace, intent.explorerOpen]);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isResizingAI, setIsResizingAI] = useState(false);

  const resolved = useMemo(() => resolveLayout({ ...intent, windowWidth }), [intent, windowWidth]);

  const intentRef = useRef(intent);
  intentRef.current = intent;

  useEffect(() => {
    let compact = window.innerWidth <= DRAWER_BREAKPOINT;
    const onResize = (): void => {
      const width = window.innerWidth;
      const crossed = compact !== width <= DRAWER_BREAKPOINT;
      compact = width <= DRAWER_BREAKPOINT;
      setWindowWidth(width);
      // 两侧重新放得下时冲突结束，之前的优先顺序作废
      setIntent((prev) =>
        prev.lastOpened && (crossed || bothFit(prev, width)) ? { ...prev, lastOpened: null } : prev,
      );
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const setSidebarVisible = useCallback((update: BoolUpdate): void => {
    setIntent((prev) => withSide(prev, "explorer", update));
  }, []);
  const setShowAI = useCallback((update: BoolUpdate): void => {
    setIntent((prev) => withSide(prev, "ai", update));
  }, []);
  /** 兼容原有调用方：collapsed 与 visible 相反 */
  const setSidebarCollapsed = useCallback(
    (update: BoolUpdate): void => {
      setSidebarVisible((visible) => (typeof update === "function" ? !update(!visible) : !update));
    },
    [setSidebarVisible],
  );
  const toggleSidebar = useCallback((): void => setSidebarVisible((v) => !v), [setSidebarVisible]);
  const openSidebar = useCallback((): void => setSidebarVisible(true), [setSidebarVisible]);
  const toggleAI = useCallback((): void => setShowAI((v) => !v), [setShowAI]);
  const openAI = useCallback((): void => setShowAI(true), [setShowAI]);

  // 底部面板
  const [showBottomPanel, setShowBottomPanel] = useState(false);
  const [bottomPanelHeight, setBottomPanelHeight] = useState(BOTTOM_PANEL_DEFAULT_HEIGHT);
  const [isResizingBottomPanel, setIsResizingBottomPanel] = useState(false);
  const [bottomPanelTab, setBottomPanelTab] = useState<"terminal" | "diagnostics" | "performance">(
    "terminal",
  );

  // Diff 面板
  const [showDiffPanel, setShowDiffPanel] = useState(false);
  const [diffPanelHeight] = useState(DIFF_PANEL_DEFAULT_HEIGHT);
  const [diffData, setDiffData] = useState<DiffData | null>(null);

  // 侧边栏拖动调整宽度
  const handleSidebarResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingSidebar(true);
  }, []);

  // AI 面板拖动调整大小
  const handleAIResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingAI(true);
  }, []);

  // 拖拽期间跟随鼠标；宽度被限制在规格范围内，且始终给编辑器和另一侧留出位置
  useEffect(() => {
    const side: Side | null = isResizingSidebar ? "explorer" : isResizingAI ? "ai" : null;
    if (!side) return;

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (e: MouseEvent): void => {
      const wanted =
        side === "explorer" ? e.clientX - LAYOUT.activityBar : window.innerWidth - e.clientX;
      const max = maxDragWidth(side, { ...intentRef.current, windowWidth: window.innerWidth });
      const width = Math.max(LAYOUT[side].min, Math.min(max, wanted));
      setIntent((prev) =>
        side === "explorer" ? { ...prev, explorerWidth: width } : { ...prev, aiWidth: width },
      );
    };
    const handleMouseUp = (): void => {
      setIsResizingSidebar(false);
      setIsResizingAI(false);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizingSidebar, isResizingAI]);

  // 底部面板拖动
  const handleBottomPanelResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsResizingBottomPanel(true);
      const startY = e.clientY;
      const startHeight = bottomPanelHeight;

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const delta = startY - moveEvent.clientY;
        setBottomPanelHeight(
          Math.max(BOTTOM_PANEL_MIN_HEIGHT, Math.min(BOTTOM_PANEL_MAX_HEIGHT, startHeight + delta)),
        );
      };

      const handleMouseUp = () => {
        setIsResizingBottomPanel(false);
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };

      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "ns-resize";
      document.body.style.userSelect = "none";
    },
    [bottomPanelHeight],
  );

  // 关闭 Diff 面板
  const closeDiffPanel = useCallback(() => {
    setShowDiffPanel(false);
    setDiffData(null);
  }, []);

  // 打开 Diff 面板
  const openDiffPanel = useCallback((data: DiffData) => {
    setDiffData(data);
    setShowDiffPanel(true);
  }, []);

  return {
    // 侧边栏（实际显示状态与宽度）。Mounted：用户想让它开着；被自动让出时仍挂载、只是不显示，
    // 这样面板里的输入（提交说明、搜索词、未发送的消息）不会因为窗口变窄而丢失
    explorerMounted: intent.explorerOpen,
    explorerVisible: resolved.explorerVisible,
    sidebarWidth: resolved.explorerWidth,
    sidebarCollapsed: !resolved.explorerVisible,
    setSidebarCollapsed,
    toggleSidebar,
    openSidebar,
    isResizingSidebar,
    handleSidebarResizeStart,

    // AI 面板（实际显示状态与宽度）
    aiDrawer: windowWidth <= DRAWER_BREAKPOINT,
    aiMounted: intent.aiOpen,
    aiVisible: resolved.aiVisible,
    showAI: resolved.aiVisible,
    setShowAI,
    toggleAI,
    openAI,
    aiPanelWidth: resolved.aiWidth,
    isResizingAI,
    handleAIResizeStart,

    // 底部面板
    showBottomPanel,
    setShowBottomPanel,
    bottomPanelHeight,
    isResizingBottomPanel,
    bottomPanelTab,
    setBottomPanelTab,
    handleBottomPanelResizeStart,

    // Diff 面板
    showDiffPanel,
    setShowDiffPanel,
    diffPanelHeight,
    diffData,
    setDiffData,
    closeDiffPanel,
    openDiffPanel,
  };
}
