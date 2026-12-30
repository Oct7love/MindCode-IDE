import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import "./styles/main.css";
import "./styles/animations.css";
import "./styles/components.css";
import "./styles/markdown.css";
import "./styles/editor.css";
import CodeEditor from "./components/CodeEditor";
import { CommandPalette, type CommandPaletteMode } from "./components/CommandPalette";
import { FileContextMenu } from "./components/FileContextMenu";
import { ConfirmDialog, InputDialog } from "./components/Dialogs";
import { GitPanel } from "./components/GitPanel";
import { AIPanel } from "./components/AIPanel";
import { requestAIInputFocus, startFreshConversation } from "./components/AIPanel/newConversation";
import { DiffEditorPanel } from "./components/DiffEditorPanel";
import { applyTheme, loadTheme, saveTheme } from "./utils/themes";
import { useZoom } from "./hooks/useZoom";
import { StatusBar } from "./components/StatusBar";
import { AIPanelErrorBoundary, EditorErrorBoundary } from "./components/ErrorBoundary";
import { TitleBar } from "./components/TitleBar";
import { marketplaceService } from "../core/plugins/marketplace";
import { preloadCriticalComponents, preloadAIComponents } from "./utils/lazyComponents";
import {
  markStartupPoint,
  deferNonCriticalResources,
  precompileMonacoLanguages,
} from "./services/startupOptimizer";
import { startPeriodicCleanup } from "./services/bugFixes";
import { blockUnloadIfUnsaved } from "./services/unsavedChanges";
import { SearchPanel } from "./components/SearchPanel";
import { FileConflictBanner } from "./components/FileConflictBanner";
import { MANAGE_PROVIDERS, useProviderStore } from "./stores/useProviderStore";
import { SettingsView } from "./components/SettingsView";

// Layout Components
import type { SidebarTab } from "./components/ActivityBar";
import { ActivityBar } from "./components/ActivityBar";
import { EditorTabs } from "./components/EditorTabs";
import { EditorBreadcrumb } from "./components/EditorBreadcrumb";
import { BottomPanel } from "./components/BottomPanel";
import { LanguageSelector } from "./components/LanguageSelector";

// Extracted Components
import { McIcons } from "./components/McIcons";
import { Explorer } from "./components/Explorer";
import { WelcomePage } from "./components/WelcomePage";
import { ExtensionsPanel } from "./components/ExtensionsPanel";

// Hooks
import { useWorkspace } from "./hooks/useWorkspace";
import { useEditorFiles } from "./hooks/useEditorFiles";
import { useEditorSettings } from "./stores/useEditorSettings";
import { useEditorAutoSave } from "./hooks/useEditorAutoSave";
import { useExternalFileGuard } from "./hooks/useExternalFileGuard";
import { useAIStore, useFileStore } from "./stores";
import { usePanelLayout } from "./hooks/usePanelLayout";
import { requestGitRefresh, useGitStatus } from "./hooks/useGitStatus";
import { useFileOperations } from "./hooks/useFileOperations";

const SIDEBAR_TITLES: Record<SidebarTab, string> = {
  files: "资源管理器",
  search: "搜索",
  git: "源代码管理",
  ext: "扩展",
  settings: "设置",
};

const SETTINGS_TAB = { id: "mindcode:settings", name: "设置", path: "设置", isSettings: true };

// ==================== App ====================
const App: React.FC = () => {
  // --- Hooks ---
  const workspace = useWorkspace();
  const settings = useEditorSettings();
  const editor = useEditorFiles(workspace.workspaceRoot);
  // 自动保存暂时关闭：开启后首次编辑即白屏（setTimeout 调用方式错误）；单独修好它，又会在用户未保存时改坏文件。
  useEditorAutoSave(false, 1000);
  useExternalFileGuard();
  // 有未保存的更改时拦下关窗、重载、退出，由主进程询问是否放弃
  useEffect(() => {
    window.addEventListener("beforeunload", blockUnloadIfUnsaved);
    return () => window.removeEventListener("beforeunload", blockUnloadIfUnsaved);
  }, []);
  const layout = usePanelLayout(workspace.workspaceRoot);
  const aiBusy = useAIStore((state) => state.isLoading);
  // 设置不进入文件列表。打开时清空活动文件，避免保存、编码和 AI 引用误操作后台文件。
  const [providerJump, jump] = useState<{ id?: string }>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsActive = settingsOpen && !editor.activeFileId;
  const previousFile = useRef<string | null>(null);
  const openSettings = useCallback((): void => {
    const store = useFileStore.getState();
    if (store.activeFileId) previousFile.current = store.activeFileId;
    store.setActiveFile(null);
    setSettingsOpen(true);
  }, []);
  const closeSettings = useCallback((): void => {
    if (!canLeaveProvider()) return;
    jump(undefined);
    setSettingsOpen(false);
    const store = useFileStore.getState();
    if (!store.activeFileId)
      store.setActiveFile(
        store.openFiles.find((file) => file.id === previousFile.current)?.id ??
          store.openFiles.at(-1)?.id ??
          null,
      );
  }, []);
  const git = useGitStatus(workspace.workspaceRoot);
  const fileOps = useFileOperations(
    workspace.refreshFileTree,
    editor.openFile,
    editor.updateFilePath,
    editor.closeFilesStartingWith,
  );

  const { zoomPercent } = useZoom();
  const [tab, setTab] = useState<SidebarTab>("files");
  useEffect(() => {
    setTab("files");
  }, [workspace.workspaceRoot]);
  const { aiDrawer, aiVisible, setShowAI } = layout;
  useEffect(() => {
    const reveal = (): void => {
      if (aiDrawer) setShowAI(false);
    };
    window.addEventListener("mindcode:reveal-test", reveal);
    return () => window.removeEventListener("mindcode:reveal-test", reveal);
  }, [aiDrawer, setShowAI]);
  useEffect(() => {
    void useProviderStore.getState().refresh();
  }, []);
  useEffect(() => {
    const open = (event: Event): void => {
      if (!canLeaveProvider()) return;
      if (aiDrawer) setShowAI(false);
      openSettings();
      jump({ id: (event as CustomEvent<string>).detail });
    };
    window.addEventListener(MANAGE_PROVIDERS, open);
    return () => window.removeEventListener(MANAGE_PROVIDERS, open);
  }, [aiDrawer, setShowAI, openSettings]);
  useEffect(() => {
    if (!aiDrawer || !aiVisible) return;
    requestAIInputFocus();
    const dismiss = (e: PointerEvent): void => {
      if (document.querySelector("dialog[open]")) return;
      if (e.target instanceof Element && e.target.closest(".editor-area, .sidebar, .activitybar"))
        setShowAI(false);
    };
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, [aiDrawer, aiVisible, setShowAI]);
  const [cursorPosition, setCursorPosition] = useState({ line: 1, column: 1 });
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandPaletteMode, setCommandPaletteMode] = useState<CommandPaletteMode>("files");
  const [showLanguageSelector, setShowLanguageSelector] = useState(false);
  const [languageSelectorTarget, setLanguageSelectorTarget] = useState<string | null>(null);

  // --- Stable refs for IPC/keyboard callbacks (避免闭包过期) ---
  const openFileRef = useRef(editor.openFile);
  const saveFileRef = useRef(editor.saveFile);
  const activeFileRef = useRef(editor.activeFile);
  const activeFileIdRef = useRef(editor.activeFileId);
  const editorRefCurrent = useRef(editor.editorRef);
  const layoutRef = useRef(layout);
  const setTabRef = useRef(setTab);
  const editorRef = useRef(editor);
  const workspaceRef = useRef(workspace);
  const showCommandPaletteRef = useRef(showCommandPalette);
  const setShowCommandPaletteRef = useRef(setShowCommandPalette);
  const setCommandPaletteModeRef = useRef(setCommandPaletteMode);
  const setShowLanguageSelectorRef = useRef(setShowLanguageSelector);
  const setLanguageSelectorTargetRef = useRef(setLanguageSelectorTarget);

  useEffect(() => {
    openFileRef.current = editor.openFile;
    saveFileRef.current = editor.saveFile;
    activeFileRef.current = editor.activeFile;
    activeFileIdRef.current = settingsActive ? SETTINGS_TAB.id : editor.activeFileId;
    editorRefCurrent.current = editor.editorRef;
    layoutRef.current = layout;
    editorRef.current = editor;
    workspaceRef.current = workspace;
    showCommandPaletteRef.current = showCommandPalette;
    setShowCommandPaletteRef.current = setShowCommandPalette;
    setCommandPaletteModeRef.current = setCommandPaletteMode;
    setShowLanguageSelectorRef.current = setShowLanguageSelector;
    setLanguageSelectorTargetRef.current = setLanguageSelectorTarget;
  });

  // 关闭文件（带未保存保护）：dirty 文件需用户确认后才丢弃，避免静默丢失内容。
  const requestCloseFile = useCallback(
    (id: string) => {
      if (id === SETTINGS_TAB.id) return closeSettings();
      const ed = editorRef.current;
      const result = ed.closeFile(id);
      if (result.requiresConfirm) {
        const discard = window.confirm("该文件有未保存的更改，关闭将丢弃这些更改。确定关闭吗？");
        if (discard) ed.closeFile(id, { force: true });
      }
    },
    [closeSettings],
  );
  const requestCloseFileRef = useRef(requestCloseFile);
  requestCloseFileRef.current = requestCloseFile;

  // --- Menu event listener ---
  useEffect(() => {
    if (!window.mindcode?.onMenuEvent) return;

    const cleanup = window.mindcode.onMenuEvent(async (event, data) => {
      switch (event) {
        case "menu:newFile": {
          const newId = editor.createNewFile();
          setLanguageSelectorTarget(newId);
          setShowLanguageSelector(true);
          break;
        }
        case "menu:openFile":
          if (typeof data === "string") {
            const fileName = data.split(/[/\\]/).pop() || "file";
            openFileRef.current(data, fileName);
          }
          break;
        case "menu:openFolder":
          if (typeof data === "string") {
            if (await workspace.openFolderByPath(data)) editor.clearFiles();
          }
          break;
        case "menu:save": {
          const currentFile = activeFileRef.current;
          if (currentFile && editorRefCurrent.current?.current) {
            const content = editorRefCurrent.current.current.getValue();
            if (currentFile.isUntitled) {
              await editor.saveUntitledFile(currentFile, content, workspace.refreshFileTree);
            } else {
              saveFileRef.current(content);
            }
          }
          break;
        }
        case "menu:closeEditor":
          if (activeFileIdRef.current) requestCloseFileRef.current(activeFileIdRef.current);
          break;
        case "menu:commandPalette":
          setCommandPaletteMode("commands");
          setShowCommandPalette(true);
          break;
        case "menu:goToFile":
          setCommandPaletteMode("files");
          setShowCommandPalette(true);
          break;
        case "menu:showExplorer":
          setTab("files");
          layout.openSidebar();
          break;
        case "menu:showSearch":
          setTab("search");
          layout.openSidebar();
          break;
        case "menu:showGit":
          setTab("git");
          layout.openSidebar();
          break;
        case "menu:toggleTerminal":
          layout.setShowBottomPanel((prev) => !prev);
          layout.setBottomPanelTab("terminal");
          break;
        case "menu:toggleAI":
          layout.setShowAI((prev) => !prev);
          break;
        case "menu:findInFiles":
          setTab("search");
          layout.openSidebar();
          break;
      }
    });

    return cleanup;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // --- Keyboard shortcuts (所有外部引用通过 ref 访问，依赖数组安全为空) ---
  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const ly = layoutRef.current;

      if (ctrl && e.key === "p" && !e.shiftKey) {
        e.preventDefault();
        setCommandPaletteModeRef.current("files");
        setShowCommandPaletteRef.current(true);
        return;
      }
      if (ctrl && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setCommandPaletteModeRef.current("commands");
        setShowCommandPaletteRef.current(true);
        return;
      }
      if (ctrl && e.shiftKey && e.key === "F") {
        e.preventDefault();
        setTabRef.current("search");
        ly.setSidebarCollapsed(false);
        return;
      }
      if (ctrl && e.key === ",") {
        e.preventDefault();
        openSettings();
        return;
      }
      if (ctrl && e.key === "l") {
        e.preventDefault();
        ly.setShowAI((prev: boolean) => !prev);
        return;
      }
      if (ctrl && e.key === "b") {
        e.preventDefault();
        ly.setSidebarCollapsed((prev: boolean) => !prev);
        return;
      }
      if (ctrl && (e.key === "`" || e.key === "j")) {
        e.preventDefault();
        ly.setShowBottomPanel((prev: boolean) => !prev);
        ly.setBottomPanelTab("terminal");
        return;
      }
      if (ctrl && e.key === "w") {
        e.preventDefault();
        if (activeFileIdRef.current) requestCloseFileRef.current(activeFileIdRef.current);
        return;
      }
      if (ctrl && e.shiftKey && (e.key === "s" || e.key === "S")) {
        // 保存全部（只写 dirty 文件）
        e.preventDefault();
        void editorRef.current.saveAllFiles();
        return;
      }
      if (ctrl && e.key === "s") {
        e.preventDefault();
        const currentFile = activeFileRef.current;
        if (!currentFile) return;
        const content = editorRefCurrent.current?.current?.getValue() ?? currentFile.content;
        if (currentFile.isUntitled) {
          await editorRef.current.saveUntitledFile(
            currentFile,
            content,
            workspaceRef.current.refreshFileTree,
          );
        } else {
          saveFileRef.current(content);
        }
        return;
      }
      if (ctrl && e.key === "n") {
        e.preventDefault();
        const newId = editorRef.current.createNewFile();
        setLanguageSelectorTargetRef.current(newId);
        setShowLanguageSelectorRef.current(true);
        return;
      }
      if (ctrl && e.shiftKey && e.key === "D") {
        e.preventDefault();
        ly.setShowDiffPanel((prev: boolean) => !prev);
        return;
      }
      if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing) {
        if (document.querySelector("dialog[open]")) return;
        if (ly.showDiffPanel) {
          e.preventDefault();
          ly.closeDiffPanel();
          return;
        }
        if (showCommandPaletteRef.current) {
          e.preventDefault();
          setShowCommandPaletteRef.current(false);
        } else if (
          ly.aiDrawer &&
          ly.aiVisible &&
          !useAIStore.getState().isLoading &&
          !Array.from(
            document.querySelectorAll<HTMLElement>(
              '[role="dialog"],[role="menu"],[role="listbox"],.context-picker',
            ),
          ).some((el) => !el.closest(".monaco-editor") && el.getClientRects().length > 0)
        ) {
          ly.setShowAI(false);
          document.querySelector<HTMLButtonElement>('[data-testid="titlebar-toggle-ai"]')?.focus();
        }
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openSettings]);

  // 切到某个侧栏页签并确保侧栏显示出来（窄窗口下侧栏可能被自动让出）
  const { openSidebar } = layout;
  const showTab = useCallback(
    (next: SidebarTab): void => {
      if (next === "settings") return openSettings();
      setTab(next);
      openSidebar();
    },
    [openSidebar, openSettings],
  );

  // --- Command list ---
  const commands = useMemo(
    () => [
      {
        id: "file.open",
        label: "打开文件夹",
        handler: () => {
          workspace.handleOpenFolder();
        },
      },
      {
        id: "file.save",
        label: "保存文件",
        keybinding: "Mod+S",
        handler: () => {
          if (editor.activeFile && editor.editorRef.current)
            editor.saveFile(editor.editorRef.current.getValue());
        },
      },
      {
        id: "file.close",
        label: "关闭文件",
        keybinding: "Mod+W",
        handler: () => {
          if (activeFileIdRef.current) requestCloseFileRef.current(activeFileIdRef.current);
        },
      },
      {
        id: "ai.toggle",
        label: "打开/关闭 AI 面板",
        keybinding: "Mod+L",
        handler: () => layout.setShowAI((prev) => !prev),
      },
      {
        id: "search.files",
        label: "搜索文件",
        keybinding: "Mod+P",
        handler: () => {
          setCommandPaletteMode("files");
          setShowCommandPalette(true);
        },
      },
      {
        id: "search.content",
        label: "在文件中搜索",
        keybinding: "Mod+Shift+F",
        handler: () => showTab("search"),
      },
      { id: "view.explorer", label: "显示资源管理器", handler: () => showTab("files") },
      { id: "view.search", label: "显示搜索", handler: () => showTab("search") },
      { id: "view.settings", label: "打开设置", keybinding: "Mod+,", handler: openSettings },
      { id: "view.git", label: "显示源代码管理", handler: () => showTab("git") },
      { id: "view.extensions", label: "显示扩展", handler: () => showTab("ext") },
      {
        id: "terminal.toggle",
        label: "打开/关闭底部面板",
        keybinding: "Mod+J",
        handler: () => layout.setShowBottomPanel((prev) => !prev),
      },
      {
        id: "terminal.new",
        label: "新建终端",
        handler: () => {
          layout.setShowBottomPanel(true);
          layout.setBottomPanelTab("terminal");
        },
      },
    ],
    [
      workspace.handleOpenFolder,
      editor.activeFile,
      editor.activeFileId,
      editor.closeFile,
      editor.saveFile,
    ],
  );

  // --- Theme & startup ---
  useEffect(() => {
    let deferredTimer: ReturnType<typeof setTimeout> | undefined;

    const initTheme = async () => {
      if (document.readyState === "loading") {
        await new Promise((resolve) =>
          document.addEventListener("DOMContentLoaded", resolve, { once: true }),
        );
      }
      const themeId = await loadTheme();
      applyTheme(themeId);
      marketplaceService.initializeExtensions();
      markStartupPoint("theme_loaded");
      preloadCriticalComponents();
      startPeriodicCleanup();
      deferredTimer = setTimeout(() => {
        deferNonCriticalResources();
        precompileMonacoLanguages();
        preloadAIComponents();
        markStartupPoint("deferred_loaded");
      }, 1500);
    };
    initTheme();

    let cleanupIpc: (() => void) | undefined;
    if (window.mindcode?.onThemeChange) {
      cleanupIpc = window.mindcode.onThemeChange((themeId: string) => {
        if (themeId === "system") return;
        applyTheme(themeId);
        saveTheme(themeId);
      });
    }
    return () => {
      if (deferredTimer) clearTimeout(deferredTimer);
      if (cleanupIpc) cleanupIpc();
    };
  }, []);

  // --- Drop handler (for opening folders by drag) ---
  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      fileOps.setIsDragging(false);

      const items = e.dataTransfer.items;
      if (!items || items.length === 0) return;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === "file") {
          const entry = item.webkitGetAsEntry?.();
          if (entry?.isDirectory) {
            const file = item.getAsFile();
            const filePath = (file as File & { path?: string })?.path;
            if (filePath) {
              if (await workspace.openFolderByPath(filePath)) editor.clearFiles();
              return;
            }
          }
        }
      }

      const files = e.dataTransfer.files;
      const firstFilePath = (files[0] as File & { path?: string })?.path;
      if (files.length > 0 && firstFilePath) {
        editor.openFile(firstFilePath, files[0].name);
      }
    },
    [workspace, editor, fileOps],
  );

  // --- Render ---
  const { openFiles } = editor;
  // 保留 Monaco 实例及各文件撤销栈，不把后台文件暴露给状态栏或文件操作。
  const activeFile = settingsActive
    ? openFiles.find((file) => file.id === previousFile.current)
    : editor.activeFile;

  // 打开文件并定位到某一行（点击“问题”里的条目）
  const [reveal, setReveal] = useState<{
    path: string;
    line: number;
    column: number;
    nonce: number;
  } | null>(null);
  const openFileAt = useCallback(
    async (path: string, name: string, position?: { line: number; column: number }) => {
      await openFileRef.current(path, name);
      if (position) setReveal({ path, ...position, nonce: Date.now() });
    },
    [],
  );

  // 欢迎页页脚的版本号取自应用本身
  const [appVersion, setAppVersion] = useState<string>();
  useEffect(() => {
    void Promise.resolve(window.mindcode?.getVersion?.())
      .then((version) => {
        if (typeof version === "string" && version) setAppVersion(version);
      })
      .catch(() => undefined);
  }, []);
  const selected = activeFile?.path || "";

  return (
    <div className="workbench">
      <TitleBar
        workspaceName={
          workspace.workspaceRoot ? workspace.workspaceRoot.split(/[/\\]/).pop() : undefined
        }
        sidebarVisible={layout.explorerVisible}
        bottomPanelVisible={layout.showBottomPanel}
        aiVisible={layout.aiVisible}
        aiBusy={aiBusy}
        onToggleSidebar={layout.toggleSidebar}
        onToggleBottomPanel={() => layout.setShowBottomPanel((prev) => !prev)}
        onToggleAI={layout.toggleAI}
        onSearchClick={() => {
          setCommandPaletteMode(workspace.workspaceRoot ? "files" : "commands");
          setShowCommandPalette(true);
        }}
      />

      <div className="main-layout">
        {/* Activity Bar */}
        <ActivityBar
          gitChangeCount={git.changed}
          tab={layout.explorerVisible ? tab : null}
          onTabChange={showTab}
        />

        {/* Sidebar */}
        {layout.explorerMounted && (
          <div
            className="sidebar"
            hidden={!layout.explorerVisible}
            onDragEnter={fileOps.handleDragEnter}
            onDragLeave={fileOps.handleDragLeave}
            onDragOver={fileOps.handleDragOver}
            onDrop={handleDrop}
            style={{ width: layout.sidebarWidth }}
          >
            <div className="sidebar-title">{SIDEBAR_TITLES[tab]}</div>
            <div className="sidebar-body">
              {/* 资源管理器一直挂着，只是在别的页签下隐藏：切走再切回，展开的文件夹和滚动位置都还在 */}
              <div className="explorer-pane" hidden={tab !== "files"}>
                <Explorer
                  workspaceRoot={workspace.workspaceRoot}
                  workspaceName={workspace.workspaceName}
                  tree={workspace.fileTree}
                  selectedPath={selected}
                  contextMenuPath={
                    fileOps.contextMenu.isOpen ? fileOps.contextMenu.targetPath : null
                  }
                  gitFiles={git.files}
                  onOpenFolder={workspace.handleOpenFolder}
                  onSelect={editor.openFile}
                  onContextMenu={fileOps.handleContextMenu}
                  onLoadChildren={workspace.loadDirectory}
                  onNewFile={fileOps.handleNewFile}
                  onNewFolder={fileOps.handleNewFolder}
                  onRefresh={() => {
                    void workspace.refreshFileTree();
                    requestGitRefresh();
                  }}
                />
              </div>
              {tab === "git" && <GitPanel workspacePath={workspace.workspaceRoot} />}
              {tab === "search" && (
                <SearchPanel workspacePath={workspace.workspaceRoot} onOpenFile={openFileAt} />
              )}
              {tab === "ext" && <ExtensionsPanel />}
            </div>
            {fileOps.isDragging && (
              <div className="drop-zone-overlay">
                <div className="drop-zone-icon">
                  <McIcons.Folder size={20} />
                </div>
                <div className="drop-zone-text">拖拽文件夹到此处打开</div>
              </div>
            )}
          </div>
        )}

        {/* Sidebar Resizer */}
        {layout.explorerVisible && (
          <div
            className={`sidebar-resizer${layout.isResizingSidebar ? " resizing" : ""}`}
            onMouseDown={layout.handleSidebarResizeStart}
          />
        )}

        {/* Editor Area */}
        <div className="editor-area" data-testid="editor-area">
          <EditorTabs
            openFiles={settingsOpen ? [...openFiles, SETTINGS_TAB] : openFiles}
            activeFileId={settingsActive ? SETTINGS_TAB.id : editor.activeFileId}
            onSwitchFile={(id) => (id === SETTINGS_TAB.id ? openSettings() : editor.switchFile(id))}
            onCloseFile={requestCloseFile}
          />
          {activeFile && !settingsActive && (
            <EditorBreadcrumb filePath={activeFile.path} workspaceRoot={workspace.workspaceRoot} />
          )}

          {settingsOpen && (
            <div
              className="settings-tab-page"
              hidden={!settingsActive}
              role="tabpanel"
              aria-label="设置"
            >
              <SettingsView
                workspacePath={workspace.workspaceRoot}
                active={settingsActive}
                jump={providerJump}
                onReturn={() => {
                  closeSettings();
                  setShowAI(true);
                  requestAIInputFocus();
                }}
              />
            </div>
          )}
          <div
            hidden={settingsActive}
            className="editor-content"
            style={{
              flex: layout.showBottomPanel
                ? `1 1 calc(100% - ${layout.bottomPanelHeight}px)`
                : "1 1 100%",
            }}
          >
            {activeFile ? (
              <EditorErrorBoundary>
                {activeFile.conflictDiskContent !== undefined && (
                  <FileConflictBanner
                    onReload={() =>
                      useFileStore
                        .getState()
                        .reloadFromDisk(activeFile.id, activeFile.conflictDiskContent!)
                    }
                    onKeep={() => useFileStore.getState().clearConflict(activeFile.id)}
                    onCompare={() =>
                      layout.openDiffPanel?.({
                        path: activeFile.path,
                        originalContent: activeFile.conflictDiskContent!,
                        modifiedContent: activeFile.content,
                      })
                    }
                  />
                )}
                <CodeEditor
                  ref={editor.editorRef}
                  fontSize={settings["editor.fontSize"]}
                  tabSize={settings["editor.tabSize"]}
                  insertSpaces={settings["editor.insertSpaces"]}
                  minimap={settings["editor.minimap"]}
                  wordWrap={settings["editor.wordWrap"] ? "on" : "off"}
                  lineNumbers={settings["editor.lineNumbers"] ? "on" : "off"}
                  file={{ path: activeFile.path, content: activeFile.content }}
                  openPaths={openFiles.map((file) => file.path)}
                  reveal={reveal}
                  onContentChange={editor.updateFileContent}
                  onSave={editor.saveFile}
                  onCursorPositionChange={(line, column) => setCursorPosition({ line, column })}
                  workspacePath={workspace.workspaceRoot}
                />
              </EditorErrorBoundary>
            ) : (
              <WelcomePage
                hasWorkspace={Boolean(workspace.workspaceRoot)}
                workspaceName={workspace.workspaceRoot ? workspace.workspaceName : undefined}
                version={appVersion}
                onNewChat={() => {
                  layout.setShowAI(true);
                  startFreshConversation();
                  // 面板可能刚被打开，等输入框挂载后再聚焦
                  window.setTimeout(requestAIInputFocus, 60);
                }}
                onQuickOpen={() => {
                  setCommandPaletteMode("files");
                  setShowCommandPalette(true);
                }}
                onOpenTerminal={() => {
                  layout.setShowBottomPanel(true);
                  layout.setBottomPanelTab("terminal");
                }}
                onOpenFolder={workspace.handleOpenFolder}
                onOpenRecentFolder={async (path: string) => {
                  if (await workspace.openFolderByPath(path)) editor.clearFiles();
                }}
              />
            )}
          </div>

          {/* Bottom Panel */}
          {layout.showBottomPanel && (
            <BottomPanel
              height={layout.bottomPanelHeight}
              activeTab={layout.bottomPanelTab}
              workspacePath={workspace.workspaceRoot || ""}
              isVisible={layout.showBottomPanel}
              onTabChange={layout.setBottomPanelTab}
              onClose={() => layout.setShowBottomPanel(false)}
              onResizeStart={layout.handleBottomPanelResizeStart}
              onOpenFile={openFileAt}
            />
          )}

          {/* Diff Editor Panel */}
          {layout.showDiffPanel && layout.diffData && (
            <div className="bottom-panel diff-panel" style={{ height: layout.diffPanelHeight }}>
              <DiffEditorPanel
                originalPath={layout.diffData.path}
                originalContent={layout.diffData.originalContent}
                modifiedContent={layout.diffData.modifiedContent}
                language={layout.diffData.language}
                isVisible={layout.showDiffPanel}
                onApply={async (content) => {
                  const path = layout.diffData!.path;
                  const store = useFileStore.getState();
                  const file = store.openFiles.find((f) => f.path === path);
                  if (file && (await store.saveFileById(file.id, path, content))) {
                    store.clearConflict(file.id);
                    layout.closeDiffPanel();
                  }
                }}
                onReject={layout.closeDiffPanel}
                onClose={layout.closeDiffPanel}
              />
            </div>
          )}
        </div>

        {/* 保持挂载，收起抽屉不会取消任务或清空输入。 */}
        <div
          className={layout.aiDrawer ? "ai-panel-wrap ai-drawer" : "ai-panel-wrap"}
          hidden={!layout.aiVisible}
        >
          {!layout.aiDrawer && (
            <div
              className={`ai-panel-resizer${layout.isResizingAI ? " resizing" : ""}`}
              onMouseDown={layout.handleAIResizeStart}
            />
          )}
          <AIPanelErrorBoundary>
            <AIPanel
              onOpenFolder={workspace.handleOpenFolder}
              onClose={() => layout.setShowAI(false)}
              width={layout.aiPanelWidth}
              isResizing={layout.isResizingAI}
            />
          </AIPanelErrorBoundary>
        </div>
      </div>

      {/* Status Bar */}
      <StatusBar
        git={git}
        activeFile={editor.activeFile}
        settingsActive={settingsActive}
        zoomPercent={zoomPercent}
        cursorPosition={cursorPosition}
        onLanguageChange={(id, lang) => editor.setFileLanguage(id, lang)}
      />

      {/* Command Palette */}
      <CommandPalette
        isOpen={showCommandPalette}
        mode={commandPaletteMode}
        workspaceRoot={workspace.workspaceRoot}
        onOpenFile={editor.openFile}
        onClose={() => setShowCommandPalette(false)}
        commands={commands}
      />

      {/* File Context Menu */}
      <FileContextMenu
        isOpen={fileOps.contextMenu.isOpen}
        position={fileOps.contextMenu.position}
        targetPath={fileOps.contextMenu.targetPath}
        targetName={fileOps.contextMenu.targetName}
        isFolder={fileOps.contextMenu.isFolder}
        isWorkspaceRoot={fileOps.contextMenu.targetPath === workspace.workspaceRoot}
        onClose={fileOps.closeContextMenu}
        onNewFile={fileOps.handleNewFile}
        onNewFolder={fileOps.handleNewFolder}
        onRename={fileOps.handleRename}
        onDelete={fileOps.handleDelete}
        onCopy={fileOps.handleCopy}
        onPaste={fileOps.handlePaste}
        hasCopiedPath={!!fileOps.copiedPath}
      />

      {/* Dialogs */}
      <InputDialog
        isOpen={fileOps.inputDialog.isOpen}
        title={fileOps.inputDialog.title}
        placeholder={fileOps.inputDialog.placeholder}
        defaultValue={fileOps.inputDialog.defaultValue}
        confirmText={fileOps.inputDialog.confirmText}
        onConfirm={fileOps.inputDialog.onConfirm}
        onCancel={fileOps.closeInputDialog}
      />
      <ConfirmDialog
        isOpen={fileOps.confirmDialog.isOpen}
        title={fileOps.confirmDialog.title}
        message={fileOps.confirmDialog.message}
        subject={fileOps.confirmDialog.subject}
        confirmText="删除"
        danger={true}
        onConfirm={fileOps.confirmDialog.onConfirm}
        onCancel={fileOps.closeConfirmDialog}
      />

      {/* Language Selector */}
      <LanguageSelector
        isOpen={showLanguageSelector}
        targetFileId={languageSelectorTarget}
        onSelect={(langId) => {
          if (languageSelectorTarget) {
            editor.setFileLanguage(languageSelectorTarget, langId);
          }
          setShowLanguageSelector(false);
          setLanguageSelectorTarget(null);
        }}
        onClose={() => {
          setShowLanguageSelector(false);
          setLanguageSelectorTarget(null);
        }}
      />
    </div>
  );
};

export default App;

function canLeaveProvider(): boolean {
  return (
    !document.querySelector("[data-provider-dirty=true]") ||
    window.confirm("放弃尚未保存的供应商修改？")
  );
}
