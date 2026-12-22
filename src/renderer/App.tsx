import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import "./styles/main.css";
import "./styles/animations.css";
import "./styles/ai-panel.css";
import "./styles/components.css";
import "./styles/markdown.css";
import "./styles/editor.css";
import CodeEditor from "./components/CodeEditor";
import { CommandPalette, type CommandPaletteMode } from "./components/CommandPalette";
import { FileContextMenu, InputDialog, ConfirmDialog } from "./components/FileContextMenu";
import { GitPanel } from "./components/GitPanel";
import { AIPanel } from "./components/AIPanel";
import { requestAIInputFocus, startFreshConversation } from "./components/AIPanel/newConversation";
import { DiffEditorPanel } from "./components/DiffEditorPanel";
import { ComposerPanel } from "./components/ComposerPanel";
import { DebugPanel } from "./components/Debugger";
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
import { useEditorAutoSave } from "./hooks/useEditorAutoSave";
import { useExternalFileGuard } from "./hooks/useExternalFileGuard";
import { useFileStore } from "./stores";
import { usePanelLayout } from "./hooks/usePanelLayout";
import { requestGitRefresh, useGitStatus } from "./hooks/useGitStatus";
import { useFileOperations } from "./hooks/useFileOperations";

const SIDEBAR_TITLES: Record<SidebarTab, string> = {
  files: "资源管理器",
  search: "搜索",
  git: "源代码管理",
  debug: "运行和调试",
  ext: "扩展",
  settings: "设置",
};

// ==================== App ====================
const App: React.FC = () => {
  // --- Hooks ---
  const workspace = useWorkspace();
  const editor = useEditorFiles(workspace.workspaceRoot);
  // 自动保存暂时关闭：开启后首次编辑即白屏（setTimeout 调用方式错误）；单独修好它，又会在用户未保存时改坏文件。
  useEditorAutoSave(false, 1000);
  useExternalFileGuard();
  // 有未保存的更改时拦下关窗、重载、退出，由主进程询问是否放弃
  useEffect(() => {
    window.addEventListener("beforeunload", blockUnloadIfUnsaved);
    return () => window.removeEventListener("beforeunload", blockUnloadIfUnsaved);
  }, []);
  const layout = usePanelLayout();
  const git = useGitStatus(workspace.workspaceRoot);
  const fileOps = useFileOperations(
    workspace.refreshFileTree,
    editor.openFile,
    editor.updateFilePath,
    editor.closeFilesStartingWith,
  );

  const { zoomPercent } = useZoom();
  const [tab, setTab] = useState<SidebarTab>("files");
  const [cursorPosition, setCursorPosition] = useState({ line: 1, column: 1 });
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandPaletteMode, setCommandPaletteMode] = useState<CommandPaletteMode>("files");
  const [showLanguageSelector, setShowLanguageSelector] = useState(false);
  const [languageSelectorTarget, setLanguageSelectorTarget] = useState<string | null>(null);

  // --- Stable refs for IPC/keyboard callbacks (避免闭包过期) ---
  const openFileRef = useRef(editor.openFile);
  const saveFileRef = useRef(editor.saveFile);
  const closeFileRef = useRef(editor.closeFile);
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
    closeFileRef.current = editor.closeFile;
    activeFileRef.current = editor.activeFile;
    activeFileIdRef.current = editor.activeFileId;
    editorRefCurrent.current = editor.editorRef;
    layoutRef.current = layout;
    setTabRef.current = setTab;
    editorRef.current = editor;
    workspaceRef.current = workspace;
    showCommandPaletteRef.current = showCommandPalette;
    setShowCommandPaletteRef.current = setShowCommandPalette;
    setCommandPaletteModeRef.current = setCommandPaletteMode;
    setShowLanguageSelectorRef.current = setShowLanguageSelector;
    setLanguageSelectorTargetRef.current = setLanguageSelectorTarget;
  });

  // 关闭文件（带未保存保护）：dirty 文件需用户确认后才丢弃，避免静默丢失内容。
  const requestCloseFile = useCallback((id: string) => {
    const ed = editorRef.current;
    const result = ed.closeFile(id);
    if (result.requiresConfirm) {
      const discard = window.confirm("该文件有未保存的更改，关闭将丢弃这些更改。确定关闭吗？");
      if (discard) ed.closeFile(id, { force: true });
    }
  }, []);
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
      if (ctrl && e.shiftKey && e.key === "P") {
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
        setTabRef.current("settings");
        ly.setSidebarCollapsed(false);
        return;
      }
      if (ctrl && e.shiftKey && e.key === "I") {
        e.preventDefault();
        ly.setShowComposer(true);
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
      if (e.key === "F5" && !ctrl && !e.shiftKey) {
        e.preventDefault();
        setTabRef.current("debug");
        ly.setSidebarCollapsed(false);
        return;
      }
      if (ctrl && e.key === "w") {
        e.preventDefault();
        if (activeFileIdRef.current) closeFileRef.current(activeFileIdRef.current);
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
        const content = editorRefCurrent.current?.current?.getValue() || currentFile.content;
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
      if (e.key === "Escape") {
        if (ly.showDiffPanel) {
          e.preventDefault();
          ly.closeDiffPanel();
          return;
        }
        if (showCommandPaletteRef.current) {
          e.preventDefault();
          setShowCommandPaletteRef.current(false);
        }
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []); // 所有引用通过 ref 访问，无需额外依赖

  // 切到某个侧栏页签并确保侧栏显示出来（窄窗口下侧栏可能被自动让出）
  const { openSidebar } = layout;
  const showTab = useCallback(
    (next: SidebarTab): void => {
      setTab(next);
      openSidebar();
    },
    [openSidebar],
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
          if (editor.activeFileId) requestCloseFile(editor.activeFileId);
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
      { id: "debug.start", label: "启动调试", keybinding: "F5", handler: () => showTab("debug") },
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
  const { activeFile, openFiles } = editor;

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
        <ActivityBar gitChangeCount={git.changed} tab={tab} onTabChange={showTab} />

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
              {tab === "files" && (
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
              )}
              {tab === "git" && <GitPanel workspacePath={workspace.workspaceRoot} />}
              {tab === "search" && (
                <SearchPanel workspacePath={workspace.workspaceRoot} onOpenFile={editor.openFile} />
              )}
              {tab === "debug" && <DebugPanel />}
              {tab === "ext" && <ExtensionsPanel />}
              {tab === "settings" && <SettingsView workspacePath={workspace.workspaceRoot} />}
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
            openFiles={openFiles}
            activeFileId={editor.activeFileId}
            onSwitchFile={editor.switchFile}
            onCloseFile={requestCloseFile}
          />
          {activeFile && (
            <EditorBreadcrumb filePath={activeFile.path} workspaceRoot={workspace.workspaceRoot} />
          )}

          <div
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
                  <div
                    data-testid="file-conflict-banner"
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      padding: "6px 10px",
                      background: "var(--color-bg-hover)",
                      borderBottom: "1px solid var(--color-border)",
                      fontSize: 12,
                    }}
                  >
                    <span>磁盘文件已被外部修改，本地有未保存更改。</span>
                    <button
                      type="button"
                      data-testid="file-conflict-reload"
                      onClick={() =>
                        useFileStore
                          .getState()
                          .reloadFromDisk(activeFile.id, activeFile.conflictDiskContent!)
                      }
                    >
                      Reload
                    </button>
                    <button
                      type="button"
                      data-testid="file-conflict-keep"
                      onClick={() => useFileStore.getState().clearConflict(activeFile.id)}
                    >
                      Keep local
                    </button>
                    <button
                      type="button"
                      data-testid="file-conflict-compare"
                      onClick={() =>
                        layout.openDiffPanel?.({
                          path: activeFile.path,
                          originalContent: activeFile.conflictDiskContent!,
                          modifiedContent: activeFile.content,
                        })
                      }
                    >
                      Compare
                    </button>
                  </div>
                )}
                <CodeEditor
                  ref={editor.editorRef}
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
                  const result = await window.mindcode?.fs?.writeFile?.(
                    layout.diffData!.path,
                    content,
                  );
                  if (result?.success) {
                    const file = openFiles.find((f) => f.path === layout.diffData!.path);
                    if (file) {
                      useFileStore.getState().updateFileContent(file.id, content);
                      useFileStore.getState().markFileSaved(file.id);
                    }
                    layout.closeDiffPanel();
                  }
                }}
                onReject={layout.closeDiffPanel}
                onClose={layout.closeDiffPanel}
              />
            </div>
          )}
        </div>

        {/* AI Panel */}
        {layout.aiMounted && (
          <div className="ai-panel-wrap" hidden={!layout.aiVisible}>
            <div
              className={`ai-panel-resizer${layout.isResizingAI ? " resizing" : ""}`}
              onMouseDown={layout.handleAIResizeStart}
            />
            <AIPanelErrorBoundary>
              <AIPanel
                onClose={() => layout.setShowAI(false)}
                width={layout.aiPanelWidth}
                isResizing={layout.isResizingAI}
              />
            </AIPanelErrorBoundary>
          </div>
        )}
      </div>

      {/* Status Bar */}
      <StatusBar
        git={git}
        activeFile={activeFile}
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

      {/* Composer Panel */}
      <ComposerPanel
        isOpen={layout.showComposer}
        onClose={() => layout.setShowComposer(false)}
        workspacePath={workspace.workspaceRoot || undefined}
      />
    </div>
  );
};

export default App;
