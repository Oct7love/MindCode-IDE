/**
 * MindCode Main Process Entry Point
 *
 * Electron 主进程入口。负责：
 * - 创建应用窗口
 * - 注册应用菜单
 * - 注册所有 IPC 处理器（模块化）
 * - 启动性能追踪
 */

import { guardConsolePipe } from "./console-pipe";
guardConsolePipe(process.stdout);
guardConsolePipe(process.stderr);

// 在应用模块加载前注入环境变量
import { config as loadDotenv } from "dotenv";
import * as _path from "path";
loadDotenv({ path: _path.resolve(__dirname, "../../../.env") });

import type { MenuItemConstructorOptions } from "electron";
import { app, BrowserWindow, dialog, Menu, session, shell, powerMonitor } from "electron";
import * as path from "path";
import { markStartup } from "../core/performance";
import {
  registerFSHandlers,
  registerAIHandlers,
  cancelAgentActions,
  suspendRehearsal,
  registerGitHandlers,
  registerTerminalHandlers,
  registerSettingsHandlers,
  registerDebugHandlers,
  registerLSPHandlers,
  registerIndexHandlers,
  resetWorkspaceIndex,
  registerDashboardHandlers,
  registerPluginHandlers,
  registerMarketplaceHandlers,
  abortAllStreamSessions,
  type IPCContext,
} from "./ipc";
import { typedHandle, typedOn, sendToRenderer } from "./ipc/_typed";
import { titleBarOptions } from "./window-options";
import { initLogging } from "./log-setup";
import { confirmDiscardOnUnload } from "./unsaved-changes-dialog";

markStartup("main_start");

let mainWindow: BrowserWindow | null = null;

const isDev = process.argv.includes("--dev") || process.env.NODE_ENV === "development";

/** 开发模式下的加载重试配置 */
const DEV_SERVER_URL = "http://localhost:5173";
const MAX_LOAD_RETRIES = 10;
const RETRY_BASE_DELAY_MS = 500;
const RETRY_MAX_DELAY_MS = 3000;

/** 窗口默认尺寸 */
const DEFAULT_WINDOW_WIDTH = 1400;
const DEFAULT_WINDOW_HEIGHT = 900;
const MIN_WINDOW_WIDTH = 800;
const MIN_WINDOW_HEIGHT = 600;

// ==================== IPC Context ====================
let _workspacePath: string | null = null;
const ipcContext: IPCContext = {
  getMainWindow: () => mainWindow,
  isDev,
  getWorkspacePath: () => _workspacePath,
  setWorkspacePath: (p) => {
    if (p !== _workspacePath) {
      cancelAgentActions();
      resetWorkspaceIndex();
    }
    _workspacePath = p;
  },
};

// ==================== Window Management ====================
function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    title: "MindCode",
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
    ...titleBarOptions(process.platform),
  });

  if (isDev) {
    mainWindow.loadURL(DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, "../../renderer/index.html"));
  }

  // 安全：外链一律交给系统浏览器，禁止在应用内新建 Electron 窗口打开（防钓鱼/逃逸）。
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  // 安全：阻止主窗口导航离开应用自身 origin（dev server / 本地 file://）；
  // 外部 http(s) 链接改由系统浏览器打开，避免顶层导航被污染内容劫持。
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const isDevServer = isDev && url.startsWith(DEV_SERVER_URL);
    const isLocalFile = url.startsWith("file://");
    if (!isDevServer && !isLocalFile) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    }
  });

  // 渲染进程有未保存的更改时会拦下关窗、重载、退出，这里询问用户是否放弃
  const win = mainWindow;
  win.webContents.on("will-prevent-unload", (event) => confirmDiscardOnUnload(win, event));

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  // 开发模式下自动重试加载
  let retryCount = 0;
  mainWindow.webContents.on("did-fail-load", () => {
    if (isDev && retryCount < MAX_LOAD_RETRIES) {
      retryCount++;
      const delay = Math.min(RETRY_BASE_DELAY_MS * retryCount, RETRY_MAX_DELAY_MS);
      setTimeout(() => mainWindow?.loadURL(DEV_SERVER_URL), delay);
    }
  });
}

// ==================== Window Control IPC ====================
typedOn("window:minimize", () => mainWindow?.minimize());
typedOn("window:maximize", () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
typedOn("window:close", () => mainWindow?.close());
typedHandle("window:isMaximized", () => mainWindow?.isMaximized() ?? false);
typedOn("window:showMenu", (_event, x, y) => {
  const menu = Menu.getApplicationMenu();
  if (menu && mainWindow) menu.popup({ window: mainWindow, x: Math.round(x), y: Math.round(y) });
});

// ==================== Application Menu ====================
function createMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: "文件",
      submenu: [
        { label: "新建窗口", accelerator: "CmdOrCtrl+Shift+N", click: () => createWindow() },
        {
          label: "新建文件",
          accelerator: "CmdOrCtrl+N",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:newFile"),
        },
        { type: "separator" },
        {
          label: "打开文件…",
          accelerator: "CmdOrCtrl+O",
          click: async () => {
            const result = await dialog.showOpenDialog(mainWindow!, {
              properties: ["openFile"],
              filters: [
                { name: "所有文件", extensions: ["*"] },
                { name: "TypeScript", extensions: ["ts", "tsx"] },
                { name: "JavaScript", extensions: ["js", "jsx"] },
                { name: "JSON", extensions: ["json"] },
              ],
            });
            if (!result.canceled && result.filePaths.length > 0) {
              sendToRenderer(mainWindow?.webContents, "menu:openFile", result.filePaths[0]);
            }
          },
        },
        {
          label: "打开文件夹…",
          accelerator: "CmdOrCtrl+K CmdOrCtrl+O",
          click: async () => {
            const result = await dialog.showOpenDialog(mainWindow!, {
              properties: ["openDirectory"],
            });
            if (!result.canceled && result.filePaths.length > 0) {
              sendToRenderer(mainWindow?.webContents, "menu:openFolder", result.filePaths[0]);
            }
          },
        },
        { type: "separator" },
        {
          label: "保存",
          accelerator: "CmdOrCtrl+S",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:save"),
        },
        {
          label: "另存为…",
          accelerator: "CmdOrCtrl+Shift+S",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:saveAs"),
        },
        { type: "separator" },
        {
          label: "关闭编辑器",
          accelerator: "CmdOrCtrl+W",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:closeEditor"),
        },
        {
          label: "关闭窗口",
          accelerator: "CmdOrCtrl+Shift+W",
          click: () => mainWindow?.close(),
        },
        { type: "separator" },
        { label: "退出", accelerator: "Alt+F4", click: () => app.quit() },
      ],
    },
    {
      label: "编辑",
      submenu: [
        { label: "撤销", accelerator: "CmdOrCtrl+Z", role: "undo" },
        { label: "重做", accelerator: "CmdOrCtrl+Y", role: "redo" },
        { type: "separator" },
        { label: "剪切", accelerator: "CmdOrCtrl+X", role: "cut" },
        { label: "复制", accelerator: "CmdOrCtrl+C", role: "copy" },
        { label: "粘贴", accelerator: "CmdOrCtrl+V", role: "paste" },
        { type: "separator" },
        {
          label: "查找",
          accelerator: "CmdOrCtrl+F",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:find"),
        },
        {
          label: "在文件中查找",
          accelerator: "CmdOrCtrl+Shift+F",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:findInFiles"),
        },
        {
          label: "替换",
          accelerator: "CmdOrCtrl+H",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:replace"),
        },
      ],
    },
    {
      label: "视图",
      submenu: [
        {
          label: "命令面板…",
          accelerator: "CmdOrCtrl+Shift+P",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:commandPalette"),
        },
        { type: "separator" },
        {
          label: "资源管理器",
          accelerator: "CmdOrCtrl+Shift+E",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:showExplorer"),
        },
        {
          label: "搜索",
          accelerator: "CmdOrCtrl+Shift+F",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:showSearch"),
        },
        {
          label: "源代码管理",
          accelerator: "CmdOrCtrl+Shift+G",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:showGit"),
        },
        { type: "separator" },
        {
          label: "终端",
          accelerator: "CmdOrCtrl+`",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:toggleTerminal"),
        },
        {
          label: "AI 对话",
          accelerator: "CmdOrCtrl+L",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:toggleAI"),
        },
        { type: "separator" },
        {
          label: "重新加载",
          accelerator: "CmdOrCtrl+R",
          click: () => mainWindow?.webContents.reload(),
        },
        { type: "separator" },
        {
          label: "主题",
          submenu: [
            {
              label: "深色主题",
              submenu: [
                {
                  label: "MindCode Obsidian",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "mindcode-dark"),
                },
                {
                  label: "Dark+ (VS Code)",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "dark-plus"),
                },
                { type: "separator" },
                {
                  label: "Catppuccin Mocha",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "catppuccin-mocha"),
                },
                {
                  label: "Catppuccin Macchiato",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "catppuccin-macchiato"),
                },
                {
                  label: "Catppuccin Frappé",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "catppuccin-frappe"),
                },
                { type: "separator" },
                {
                  label: "Tokyo Night",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "tokyo-night"),
                },
                {
                  label: "Tokyo Night Storm",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "tokyo-night-storm"),
                },
                { type: "separator" },
                {
                  label: "Kanagawa Wave",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "kanagawa-wave"),
                },
                {
                  label: "Kanagawa Dragon",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "kanagawa-dragon"),
                },
                { type: "separator" },
                {
                  label: "Dracula",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "dracula"),
                },
                {
                  label: "One Dark Pro",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "one-dark-pro"),
                },
                {
                  label: "Monokai",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "monokai"),
                },
                { type: "separator" },
                {
                  label: "GitHub Dark",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "github-dark"),
                },
                {
                  label: "Nord",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "nord"),
                },
                {
                  label: "Gruvbox Dark",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "gruvbox-dark"),
                },
                {
                  label: "Solarized Dark",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "solarized-dark"),
                },
                { type: "separator" },
                {
                  label: "Rosé Pine",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "rose-pine"),
                },
                {
                  label: "Night Owl",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "night-owl"),
                },
                {
                  label: "Material Ocean",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "material-ocean"),
                },
                {
                  label: "Ayu Dark",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "ayu-dark"),
                },
              ],
            },
            {
              label: "浅色主题",
              submenu: [
                {
                  label: "Light+（默认浅色）",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "light-plus"),
                },
                {
                  label: "GitHub Light",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "github-light"),
                },
                {
                  label: "Quiet Light",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "quiet-light"),
                },
                { type: "separator" },
                {
                  label: "Catppuccin Latte",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "catppuccin-latte"),
                },
                {
                  label: "Solarized Light",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "solarized-light"),
                },
                {
                  label: "One Light",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "one-light"),
                },
                {
                  label: "Rosé Pine Dawn",
                  click: () =>
                    sendToRenderer(mainWindow?.webContents, "theme:change", "rose-pine-dawn"),
                },
              ],
            },
            {
              label: "高对比度",
              submenu: [
                {
                  label: "深色高对比度",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "hc-black"),
                },
                {
                  label: "浅色高对比度",
                  click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "hc-light"),
                },
              ],
            },
            { type: "separator" },
            {
              label: "跟随系统",
              click: () => sendToRenderer(mainWindow?.webContents, "theme:change", "system"),
            },
          ],
        },
        { type: "separator" },
        { label: "放大", accelerator: "CmdOrCtrl+=", role: "zoomIn" },
        { label: "缩小", accelerator: "CmdOrCtrl+-", role: "zoomOut" },
        { label: "重置缩放", accelerator: "CmdOrCtrl+0", role: "resetZoom" },
        { type: "separator" },
        { label: "切换全屏", accelerator: "F11", role: "togglefullscreen" },
      ],
    },
    {
      label: "转到",
      submenu: [
        {
          label: "转到文件…",
          accelerator: "CmdOrCtrl+P",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:goToFile"),
        },
        {
          label: "转到行…",
          accelerator: "CmdOrCtrl+G",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:goToLine"),
        },
      ],
    },
    {
      label: "终端",
      submenu: [
        {
          label: "新建终端",
          accelerator: "CmdOrCtrl+Shift+`",
          click: () => sendToRenderer(mainWindow?.webContents, "menu:newTerminal"),
        },
      ],
    },
    {
      label: "帮助",
      submenu: [
        {
          label: "切换开发者工具",
          accelerator: "F12",
          click: () => mainWindow?.webContents.toggleDevTools(),
        },
        { type: "separator" },
        {
          label: "关于 MindCode",
          click: () => {
            dialog.showMessageBox(mainWindow!, {
              type: "info",
              title: "关于 MindCode",
              message: "MindCode",
              detail: `AI 原生代码编辑器\n版本 ${app.getVersion()}\n\n基于 Electron、React 与 TypeScript 构建`,
            });
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ==================== App Lifecycle ====================
app.whenReady().then(() => {
  markStartup("app_ready");

  // CSP 安全策略
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          isDev
            ? "default-src 'self'; script-src 'self' 'unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:* http://localhost:*; font-src 'self' data:; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none';"
            : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self';",
        ],
      },
    });
  });

  // 初始化日志系统（必须在 IPC 注册之前）
  initLogging(isDev);

  createMenu();
  createWindow();

  // 注册所有 IPC 处理器
  registerFSHandlers(ipcContext);
  registerAIHandlers(ipcContext);
  powerMonitor.on("suspend", suspendRehearsal);
  registerGitHandlers(ipcContext);
  registerTerminalHandlers(ipcContext);
  registerSettingsHandlers(ipcContext);
  registerDebugHandlers(ipcContext);
  registerLSPHandlers(ipcContext);
  registerIndexHandlers(ipcContext);
  registerDashboardHandlers(ipcContext);
  registerPluginHandlers(ipcContext);
  registerMarketplaceHandlers(ipcContext);
});

// 挂在 will-quit 而非 before-quit：退出可能在未保存确认里被取消，此时不应中止正在生成的 AI 回复
let quittingAfterCommand = false;
app.on("will-quit", (event) => {
  abortAllStreamSessions();
  const draining = cancelAgentActions();
  if (draining && !quittingAfterCommand) {
    event.preventDefault();
    const timer = setTimeout(resumeQuit, 10500);
    function resumeQuit(): void {
      if (quittingAfterCommand) return;
      clearTimeout(timer);
      quittingAfterCommand = true;
      app.quit();
    }
    void draining.then(resumeQuit, resumeQuit);
  }
});

app.on("window-all-closed", () => {
  abortAllStreamSessions();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (mainWindow === null) {
    createWindow();
  }
});
