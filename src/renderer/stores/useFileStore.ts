import type { EncodingId } from "../../shared/types/encoding";
import { create } from "zustand";
import { rememberOwnWrite } from "../services/ownWriteMemory";

export interface TreeNode {
  name: string;
  type: "file" | "folder";
  path?: string;
  children?: TreeNode[];
}

export interface EditorFile {
  id: string;
  path: string;
  name: string;
  content: string;
  language?: string;
  isDirty?: boolean;
  isUntitled?: boolean; // 是否为未保存的新文件
  encoding?: EncodingId;
  diskEncoding?: EncodingId;
  decodingFailed?: boolean;
  conflictEncoding?: EncodingId;
  // Phase 2: 预览文件支持
  isPreview?: boolean; // 是否为预览文件
  originalPath?: string; // 原始文件路径（预览文件用）
  previewSource?: "ai" | "diff"; // 预览来源
  generation?: number; // 内容版本，autoSave 用来识别保存期间的再编辑
  conflictDiskContent?: string; // 外部改盘且本地 dirty 时的磁盘内容
}

// 支持的语言列表
export const SUPPORTED_LANGUAGES = [
  { id: "plaintext", name: "Plain Text", ext: ".txt" },
  { id: "typescript", name: "TypeScript", ext: ".ts" },
  { id: "javascript", name: "JavaScript", ext: ".js" },
  { id: "typescriptreact", name: "TypeScript React", ext: ".tsx" },
  { id: "javascriptreact", name: "JavaScript React", ext: ".jsx" },
  { id: "python", name: "Python", ext: ".py" },
  { id: "json", name: "JSON", ext: ".json" },
  { id: "html", name: "HTML", ext: ".html" },
  { id: "css", name: "CSS", ext: ".css" },
  { id: "scss", name: "SCSS", ext: ".scss" },
  { id: "markdown", name: "Markdown", ext: ".md" },
  { id: "c", name: "C", ext: ".c" },
  { id: "cpp", name: "C++", ext: ".cpp" },
  { id: "csharp", name: "C#", ext: ".cs" },
  { id: "java", name: "Java", ext: ".java" },
  { id: "go", name: "Go", ext: ".go" },
  { id: "rust", name: "Rust", ext: ".rs" },
  { id: "ruby", name: "Ruby", ext: ".rb" },
  { id: "php", name: "PHP", ext: ".php" },
  { id: "sql", name: "SQL", ext: ".sql" },
  { id: "shell", name: "Shell", ext: ".sh" },
  { id: "yaml", name: "YAML", ext: ".yaml" },
  { id: "xml", name: "XML", ext: ".xml" },
] as const;

interface FileState {
  workspaceRoot: string | null; // 工作区根路径
  workspaceName: string; // 工作区名称
  fileTree: TreeNode[]; // 文件树
  openFiles: EditorFile[]; // 打开的文件列表（权威源）
  activeFileId: string | null; // 当前活动文件 ID
  selectedPath: string; // 选中的文件路径
  lastSavedById: Record<string, string>; // 保存的文本基线；编码变化也会触发未保存状态
  fileIdSeq: number;
}

export type CloseFileResult = { closed: boolean; requiresConfirm: boolean };

interface FileActions {
  setWorkspace: (root: string | null, name?: string) => void;
  setFileTree: (tree: TreeNode[]) => void;
  openFile: (file: EditorFile) => void;
  openFileByPath: (path: string, name: string) => Promise<void>;
  closeFile: (id: string) => void;
  requestCloseFile: (id: string, opts?: { force?: boolean }) => CloseFileResult;
  setActiveFile: (id: string | null) => void;
  setSelectedPath: (path: string) => void;
  updateFileContent: (id: string, content: string) => void;
  updateActiveFileContent: (content: string) => void;
  markFileSaved: (id: string) => void;
  updateFilePath: (id: string, newPath: string, newName: string) => void;
  updateFilePathByPath: (path: string, newPath: string, newName: string) => void;
  closeFilesStartingWith: (pathPrefix: string) => void;
  clearOpenFiles: () => void;
  getActiveFile: () => EditorFile | undefined;
  nextFileId: () => string;
  createNewFile: (language?: string) => string;
  setFileLanguage: (id: string, language: string) => void;
  setFileEncoding: (id: string, encoding: EncodingId) => void;
  reopenWithEncoding: (id: string, encoding: EncodingId) => Promise<void>;
  saveFile: (id: string, targetPath?: string) => Promise<boolean>;
  saveFileById: (fileId: string, path: string, content: string) => Promise<boolean>;
  saveAllDirty: () => Promise<void>;
  openPreviewFile: (
    originalPath: string,
    content: string,
    source: "ai" | "diff",
    language?: string,
  ) => void;
  pinPreview: (id: string) => void;
  closePreviewFiles: () => void;
  savePreviewFile: (id: string) => Promise<boolean>;
  setConflict: (id: string, diskContent: string, encoding?: EncodingId) => void;
  clearConflict: (id: string) => void;
  reloadFromDisk: (id: string, diskContent: string, encoding?: EncodingId) => void;
}

function showFileError(message: string): void {
  void window.mindcode?.dialog?.showMessageBox?.({
    type: "error",
    title: "文件编码与保存",
    message,
  });
}

async function writeEditorFile(file: EditorFile, path: string, content: string): Promise<boolean> {
  if (file.decodingFailed) {
    showFileError("当前编码无法完整读取原文件。请从状态栏选择正确的编码重新打开，再保存。");
    return false;
  }
  const fs = window.mindcode?.fs;
  if (!fs) return false;
  try {
    const result = file.encoding
      ? await fs.writeFile(path, content, file.encoding)
      : await fs.writeFile(path, content);
    if (result.success) {
      rememberOwnWrite(path);
      return true;
    }
    showFileError("无法保存文件：" + (result.error || "未知错误"));
  } catch (error) {
    showFileError("无法保存文件：" + String(error));
  }
  return false;
}

export const useFileStore = create<FileState & FileActions>((set, get) => ({
  workspaceRoot: null,
  workspaceName: "MindCode",
  fileTree: [],
  openFiles: [],
  activeFileId: null,
  selectedPath: "",
  lastSavedById: {},
  fileIdSeq: 0,

  setWorkspace: (root, name) =>
    set({
      workspaceRoot: root,
      workspaceName: name || root?.split(/[/\\]/).pop() || "Workspace",
      openFiles: [],
      activeFileId: null,
      selectedPath: "",
      lastSavedById: {},
    }),

  setFileTree: (fileTree) => set({ fileTree }),

  nextFileId: () => {
    const seq = get().fileIdSeq + 1;
    set({ fileIdSeq: seq });
    return `f-${Date.now()}-${seq}`;
  },

  openFile: (file) =>
    set((state) => {
      const existing = state.openFiles.find((f) => f.path === file.path);
      if (existing) return { activeFileId: existing.id, selectedPath: existing.path };
      const baseline = file.content;
      return {
        openFiles: [
          ...state.openFiles,
          { diskEncoding: file.encoding, ...file, isDirty: file.isDirty ?? false },
        ],
        activeFileId: file.id,
        selectedPath: file.path,
        lastSavedById: { ...state.lastSavedById, [file.id]: baseline },
      };
    }),

  openFileByPath: async (path, name) => {
    const existing = get().openFiles.find((f) => f.path === path);
    if (existing) {
      set({ activeFileId: existing.id, selectedPath: existing.path });
      return;
    }
    let encoding: EncodingId | undefined;
    let decodingFailed = false;
    let content = `// ${name}\n// 文件内容加载中...`;
    if (window.mindcode?.fs) {
      const result = await window.mindcode.fs.readFile(path);
      if (result.success && result.data !== undefined) {
        content = result.data;
        encoding = result.encoding;
        decodingFailed = result.lossless === false;
        if (decodingFailed)
          showFileError("未能无损读取文件。请在状态栏选择编码，按正确的编码重新打开。");
      } else {
        showFileError("无法读取文件：" + (result.error || "未知错误"));
        return;
      }
    }
    const again = get().openFiles.find((f) => f.path === path);
    if (again) {
      set({ activeFileId: again.id, selectedPath: again.path });
      return;
    }
    const id = get().nextFileId();
    const newFile: EditorFile = {
      id,
      path,
      name,
      content,
      encoding,
      diskEncoding: encoding,
      decodingFailed,
      isDirty: false,
    };
    set((state) => ({
      openFiles: [...state.openFiles, newFile],
      activeFileId: id,
      selectedPath: path,
      lastSavedById: { ...state.lastSavedById, [id]: content },
    }));
  },

  closeFile: (id) => {
    get().requestCloseFile(id, { force: true });
  },

  requestCloseFile: (id, opts) => {
    const state = get();
    const target = state.openFiles.find((f) => f.id === id);
    if (target?.isDirty && !opts?.force) {
      return { closed: false, requiresConfirm: true };
    }
    const newFiles = state.openFiles.filter((f) => f.id !== id);
    let newActiveId = state.activeFileId;
    if (state.activeFileId === id) {
      const closedIndex = state.openFiles.findIndex((f) => f.id === id);
      const newIndex = Math.min(closedIndex, newFiles.length - 1);
      newActiveId = newFiles[newIndex]?.id || null;
    }
    const lastSavedById = { ...state.lastSavedById };
    delete lastSavedById[id];
    set({
      openFiles: newFiles,
      activeFileId: newActiveId,
      selectedPath: newFiles.find((f) => f.id === newActiveId)?.path || "",
      lastSavedById,
    });
    return { closed: true, requiresConfirm: false };
  },

  setActiveFile: (activeFileId) =>
    set((state) => {
      const file = state.openFiles.find((f) => f.id === activeFileId);
      return { activeFileId, selectedPath: file?.path || state.selectedPath };
    }),

  setSelectedPath: (selectedPath) => set({ selectedPath }),

  updateFileContent: (id, content) =>
    set((state) => {
      const baseline = state.lastSavedById[id] ?? "";
      const dirty = content !== baseline;
      return {
        openFiles: state.openFiles.map((f) =>
          f.id === id
            ? {
                ...f,
                content,
                isDirty: dirty || (f.encoding ?? "utf8") !== (f.diskEncoding ?? "utf8"),
                generation: (f.generation ?? 0) + 1,
              }
            : f,
        ),
      };
    }),

  updateActiveFileContent: (content) => {
    const id = get().activeFileId;
    if (!id) return;
    get().updateFileContent(id, content);
  },

  markFileSaved: (id) =>
    set((state) => {
      const file = state.openFiles.find((f) => f.id === id);
      return {
        openFiles: state.openFiles.map((f) => (f.id === id ? { ...f, isDirty: false } : f)),
        lastSavedById: file ? { ...state.lastSavedById, [id]: file.content } : state.lastSavedById,
      };
    }),

  updateFilePath: (id, newPath, newName) =>
    set((state) => ({
      openFiles: state.openFiles.map((f) =>
        f.id === id ? { ...f, path: newPath, name: newName } : f,
      ),
    })),

  updateFilePathByPath: (path, newPath, newName) =>
    set((state) => ({
      openFiles: state.openFiles.map((f) =>
        f.path === path ? { ...f, path: newPath, name: newName } : f,
      ),
    })),

  closeFilesStartingWith: (pathPrefix) =>
    set((state) => {
      const removed = state.openFiles.filter((f) => f.path.startsWith(pathPrefix));
      const openFiles = state.openFiles.filter((f) => !f.path.startsWith(pathPrefix));
      const lastSavedById = { ...state.lastSavedById };
      for (const f of removed) delete lastSavedById[f.id];
      const activeGone = state.activeFileId
        ? removed.some((f) => f.id === state.activeFileId)
        : false;
      return {
        openFiles,
        lastSavedById,
        activeFileId: activeGone ? openFiles[0]?.id || null : state.activeFileId,
      };
    }),

  clearOpenFiles: () =>
    set({
      openFiles: [],
      activeFileId: null,
      lastSavedById: {},
    }),

  getActiveFile: () => {
    const state = get();
    return state.openFiles.find((f) => f.id === state.activeFileId);
  },

  // 新建未命名文件
  createNewFile: (language = "plaintext") => {
    const state = get();
    // 计算新文件编号
    const untitledFiles = state.openFiles.filter((f) => f.isUntitled);
    const maxNum = untitledFiles.reduce((max, f) => {
      const match = f.name.match(/Untitled-(\d+)/);
      return match ? Math.max(max, parseInt(match[1])) : max;
    }, 0);
    const newNum = maxNum + 1;

    const langInfo = SUPPORTED_LANGUAGES.find((l) => l.id === language) || SUPPORTED_LANGUAGES[0];
    const newId = get().nextFileId();
    const newFile: EditorFile = {
      id: newId,
      path: `Untitled-${newNum}${langInfo.ext}`,
      name: `Untitled-${newNum}${langInfo.ext}`,
      content: "",
      language: langInfo.id,
      isDirty: false,
      isUntitled: true,
    };

    set((s) => ({
      openFiles: [...s.openFiles, newFile],
      activeFileId: newId,
      lastSavedById: { ...s.lastSavedById, [newId]: "" },
    }));

    return newId;
  },

  // 设置文件语言
  setFileLanguage: (id, language) =>
    set((state) => {
      const langInfo = SUPPORTED_LANGUAGES.find((l) => l.id === language);
      if (!langInfo) return state;

      return {
        openFiles: state.openFiles.map((f) => {
          if (f.id !== id) return f;
          // 如果是未保存文件，同时更新扩展名
          if (f.isUntitled) {
            const baseName = f.name.replace(/\.[^.]+$/, "");
            return {
              ...f,
              language,
              name: `${baseName}${langInfo.ext}`,
              path: `${baseName}${langInfo.ext}`,
            };
          }
          return { ...f, language };
        }),
      };
    }),

  // 设置文件编码
  setFileEncoding: (id, encoding) =>
    set((state) => ({
      openFiles: state.openFiles.map((f) =>
        f.id === id
          ? {
              ...f,
              encoding,
              isDirty:
                encoding !== (f.diskEncoding ?? "utf8") || f.content !== state.lastSavedById[id],
              generation: (f.generation ?? 0) + 1,
            }
          : f,
      ),
    })),

  reopenWithEncoding: async (id, encoding) => {
    const file = get().openFiles.find((f) => f.id === id);
    if (!file || file.isUntitled || file.isPreview) return;
    if (file.isDirty && !window.confirm("重新打开会丢弃未保存的更改，确定继续吗？")) return;
    const result = await window.mindcode.fs
      .readFile(file.path, encoding)
      .catch((error: unknown) => {
        showFileError(String(error));
        return null;
      });
    if (!result) return;
    if (get().openFiles.find((f) => f.id === id) !== file) return;
    if (!result.success || typeof result.data !== "string" || result.lossless === false) {
      showFileError(result.error || "无法按所选编码无损读取文件，请尝试其他编码。");
      return;
    }
    get().reloadFromDisk(id, result.data, result.encoding ?? encoding);
  },

  // 保存文件
  saveFile: async (id, targetPath) => {
    const state = get();
    const file = state.openFiles.find((f) => f.id === id);
    if (!file) return false;

    // 如果是未命名文件且没有指定路径，需要弹出保存对话框
    if (file.isUntitled && !targetPath) {
      // 使用 Electron 的保存对话框
      const result = await window.mindcode?.dialog?.showSaveDialog?.({
        defaultPath: file.name,
        filters: [{ name: "All Files", extensions: ["*"] }],
      });
      if (!result?.filePath) return false;
      targetPath = result.filePath;
    }

    const savePath = targetPath || file.path;
    if (await writeEditorFile(file, savePath, file.content)) {
      const newName = savePath.split(/[/\\]/).pop() || file.name;
      set((s) => ({
        openFiles: s.openFiles.map((f) =>
          f.id === id
            ? {
                ...f,
                path: savePath,
                name: newName,
                diskEncoding: file.encoding,
                isDirty: f.content !== file.content || f.encoding !== file.encoding,
                isUntitled: false,
              }
            : f,
        ),
        lastSavedById: { ...s.lastSavedById, [id]: file.content },
      }));
      return true;
    }
    return false;
  },

  saveFileById: async (fileId, path, content) => {
    const file = get().openFiles.find((f) => f.id === fileId && f.path === path);
    if (!file) return false;
    if (file.isUntitled) return get().saveFile(fileId);
    if (file.isPreview) return false;
    if (!(await writeEditorFile(file, path, content))) return false;
    set((s) => ({
      openFiles: s.openFiles.map((f) => {
        if (f.id !== fileId) return f;
        const changed = f.generation !== file.generation;
        return {
          ...f,
          diskEncoding: file.encoding,
          content: changed ? f.content : content,
          isDirty: changed && (f.content !== content || f.encoding !== file.encoding),
        };
      }),
      lastSavedById: { ...s.lastSavedById, [fileId]: content },
    }));
    return true;
  },

  saveAllDirty: async () => {
    const dirtyFiles = get().openFiles.filter((f) => f.isDirty && !f.isUntitled && !f.isPreview);
    for (const f of dirtyFiles) {
      await get().saveFileById(f.id, f.path, f.content);
    }
  },

  // Phase 2: 预览文件支持
  openPreviewFile: (originalPath, content, source, language) => {
    const state = get();
    const fileName = originalPath.split(/[/\\]/).pop() || "preview";
    const existingPreview = state.openFiles.find(
      (f) => f.isPreview && f.originalPath === originalPath,
    );
    if (existingPreview) {
      set({
        openFiles: state.openFiles.map((f) =>
          f.id === existingPreview.id ? { ...f, content, isDirty: true } : f,
        ),
        activeFileId: existingPreview.id,
        lastSavedById: { ...state.lastSavedById, [existingPreview.id]: content },
      });
      return;
    }

    const previewId = get().nextFileId();
    set((s) => {
      const previewFile: EditorFile = {
        id: previewId,
        path: `[Preview] ${originalPath}`,
        name: `[Preview] ${fileName}`,
        content,
        language,
        isDirty: true,
        isPreview: true,
        originalPath,
        previewSource: source,
      };

      return {
        openFiles: [...s.openFiles, previewFile],
        activeFileId: previewId,
        selectedPath: originalPath,
        lastSavedById: { ...s.lastSavedById, [previewId]: content },
      };
    });
  },

  pinPreview: (id) =>
    set((state) => ({
      openFiles: state.openFiles.map((f) =>
        f.id === id && f.isPreview
          ? {
              ...f,
              isPreview: false,
              path: f.originalPath || f.path.replace(/^\[Preview\]\s*/, ""),
              name:
                (f.originalPath || f.name).split(/[/\\]/).pop() ||
                f.name.replace(/^\[Preview\]\s*/, ""),
            }
          : f,
      ),
    })),

  closePreviewFiles: () =>
    set((state) => {
      const nonPreviewFiles = state.openFiles.filter((f) => !f.isPreview);
      const newActiveId =
        state.activeFileId && state.openFiles.find((f) => f.id === state.activeFileId)?.isPreview
          ? nonPreviewFiles[0]?.id || null
          : state.activeFileId;
      return { openFiles: nonPreviewFiles, activeFileId: newActiveId };
    }),

  setConflict: (id, diskContent, encoding) =>
    set((state) => ({
      openFiles: state.openFiles.map((f) =>
        f.id === id ? { ...f, conflictDiskContent: diskContent, conflictEncoding: encoding } : f,
      ),
    })),

  clearConflict: (id) =>
    set((state) => ({
      openFiles: state.openFiles.map((f) =>
        f.id === id ? { ...f, conflictDiskContent: undefined, conflictEncoding: undefined } : f,
      ),
    })),

  reloadFromDisk: (id, diskContent, encoding) =>
    set((state) => ({
      openFiles: state.openFiles.map((f) =>
        f.id === id
          ? {
              ...f,
              content: diskContent,
              encoding: encoding ?? f.conflictEncoding ?? f.diskEncoding ?? f.encoding,
              diskEncoding: encoding ?? f.conflictEncoding ?? f.diskEncoding ?? f.encoding,
              decodingFailed: false,
              isDirty: false,
              conflictDiskContent: undefined,
              conflictEncoding: undefined,
              generation: (f.generation ?? 0) + 1,
            }
          : f,
      ),
      lastSavedById: { ...state.lastSavedById, [id]: diskContent },
    })),

  savePreviewFile: async (id) => {
    const state = get();
    const file = state.openFiles.find((f) => f.id === id);
    if (!file?.isPreview || !file.originalPath) return false;

    // 保存到原始路径
    const original = await window.mindcode.fs.readFile(file.originalPath);
    if (!original.success && !original.error?.includes("ENOENT")) {
      showFileError(original.error || "无法读取原文件的编码");
      return false;
    }
    const encoding = file.encoding ?? original.encoding;
    if (
      await writeEditorFile(
        { ...file, encoding, decodingFailed: original.lossless === false },
        file.originalPath,
        file.content,
      )
    ) {
      // 转换为普通文件
      set((s) => ({
        openFiles: s.openFiles.map((f) =>
          f.id === id
            ? {
                ...f,
                path: file.originalPath!,
                encoding,
                diskEncoding: encoding,
                name: file.originalPath!.split(/[/\\]/).pop() || "file",
                isPreview: false,
                originalPath: undefined,
                previewSource: undefined,
                isDirty: false,
              }
            : f,
        ),
        lastSavedById: { ...s.lastSavedById, [id]: file.content },
      }));
      return true;
    }
    return false;
  },
}));
