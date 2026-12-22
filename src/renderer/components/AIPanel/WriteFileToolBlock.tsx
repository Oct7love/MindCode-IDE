/**
 * WriteFileToolBlock - 文件写入工具的 Diff 预览组件
 * 当 AI 调用 workspace_writeFile 时，显示 Diff 对比而非普通 ToolBlock
 */
import React, { useState, useEffect, useCallback, memo } from "react";
import { DiffBlock } from "./DiffBlock";
import { toolIcon, toolLabel } from "./aiIcons";
import { StatusMark } from "./StatusMark";
import { useFileStore } from "../../stores";
import { agentToolService } from "../../services/agentToolService";
import { getRawErrorMessage } from "../../../shared/utils/errors";

/** 相对路径按工作区根解析；绝对路径（含 Windows 盘符）原样返回 */
function resolveWorkspacePath(filePath: string, workspaceRoot: string | null): string {
  if (!workspaceRoot || filePath.startsWith("/") || /^[a-zA-Z]:[/\\]/.test(filePath)) {
    return filePath;
  }
  return `${workspaceRoot}/${filePath}`.replace(/\\/g, "/");
}

const WriteIcon = toolIcon("workspace_writeFile");
const WRITE_LABEL = toolLabel("workspace_writeFile");

interface WriteFileToolBlockProps {
  id: string;
  filePath: string;
  newContent: string;
  status: "pending" | "running" | "success" | "failed";
  error?: string;
  duration?: number;
}

export const WriteFileToolBlock: React.FC<WriteFileToolBlockProps> = memo(
  ({ id: _id, filePath, newContent, status, error, duration }) => {
    const [oldContent, setOldContent] = useState<string>("");
    const [isLoading, setIsLoading] = useState(true);
    const [isApplied, setIsApplied] = useState(false);
    const [isApplying, setIsApplying] = useState(false);
    const [isRejected, setIsRejected] = useState(false);
    const [_applyError, setApplyError] = useState<string | null>(null);

    const { openFiles, updateFileContent, markFileSaved, workspaceRoot } = useFileStore();

    // 模型给的常是相对路径，读写前按工作区根解析（规则与 agentToolService 一致）
    const fullPath = resolveWorkspacePath(filePath, workspaceRoot);

    // 读取原文件内容
    useEffect(() => {
      const loadOriginalContent = async () => {
        setIsLoading(true);
        try {
          // 这个文件如果已经被 Agent 写过，磁盘上已是新内容；真正的原内容在最早的检查点里
          const checkpoint = agentToolService
            .getCheckpoints()
            .filter((cp) => cp.filePath === fullPath)
            .sort((a, b) => a.timestamp - b.timestamp)[0];
          if (checkpoint) {
            setOldContent(checkpoint.originalContent);
            return;
          }
          const result = await window.mindcode?.fs?.readFile?.(fullPath);
          if (result?.success && result.data) {
            setOldContent(result.data);
          } else {
            // 新文件，没有原内容
            setOldContent("");
          }
        } catch (err) {
          console.error("Failed to read original file:", err);
          setOldContent("");
        } finally {
          setIsLoading(false);
        }
      };

      loadOriginalContent();
    }, [fullPath]);

    // 如果工具调用成功完成，自动标记为已应用
    useEffect(() => {
      if (status === "success" && !isApplied && !isRejected) {
        setIsApplied(true);
      }
    }, [status, isApplied, isRejected]);

    // Apply 逻辑
    const handleApply = useCallback(async () => {
      setIsApplying(true);
      setApplyError(null);

      try {
        const result = await window.mindcode?.fs?.writeFile?.(fullPath, newContent);
        if (result?.success) {
          setIsApplied(true);

          // 如果文件已在编辑器中打开，同步更新内容
          const openFile = openFiles.find((f) => f.path === fullPath);
          if (openFile) {
            updateFileContent(openFile.id, newContent);
            markFileSaved(openFile.id);
          }
        } else {
          setApplyError(result?.error || "写入失败");
        }
      } catch (err: unknown) {
        setApplyError(getRawErrorMessage(err) || "写入失败");
      } finally {
        setIsApplying(false);
      }
    }, [fullPath, newContent, openFiles, updateFileContent, markFileSaved]);

    // Reject 逻辑
    const handleReject = useCallback(() => {
      setIsRejected(true);
    }, []);

    // Open in Editor 逻辑
    const handleOpenInEditor = useCallback(async () => {
      const { openFile } = useFileStore.getState();
      const fileName = filePath.split(/[/\\]/).pop() || "untitled";

      // 以预览模式打开新内容
      openFile({
        id: `preview_${filePath}_${Date.now()}`,
        path: filePath,
        name: `[Preview] ${fileName}`,
        content: newContent,
        language: getLanguageFromPath(filePath),
        isDirty: true,
      });
    }, [filePath, newContent]);

    // 从路径推断语言
    const getLanguageFromPath = (path: string): string => {
      const ext = path.split(".").pop()?.toLowerCase() || "";
      const extMap: Record<string, string> = {
        ts: "typescript",
        tsx: "typescript",
        js: "javascript",
        jsx: "javascript",
        py: "python",
        c: "c",
        cpp: "cpp",
        h: "c",
        hpp: "cpp",
        java: "java",
        go: "go",
        rs: "rust",
        rb: "ruby",
        css: "css",
        scss: "scss",
        less: "less",
        html: "html",
        htm: "html",
        xml: "xml",
        json: "json",
        yaml: "yaml",
        yml: "yaml",
        md: "markdown",
        txt: "plaintext",
      };
      return extMap[ext] || "plaintext";
    };

    // Loading 状态
    if (isLoading) {
      return (
        <div className="tool-block">
          <div className="tool-block-compact tool-block-compact--static">
            <StatusMark status="running" />
            <WriteIcon size={13} />
            <span className="tool-compact-label">{WRITE_LABEL}</span>
            <span className="tool-compact-path" title={filePath}>
              {filePath}
            </span>
          </div>
        </div>
      );
    }

    // 错误状态（工具调用失败）
    if (status === "failed" && error) {
      return (
        <div className="tool-block expanded">
          <div className="tool-block-compact tool-block-compact--static">
            <StatusMark status="failed" />
            <WriteIcon size={13} />
            <span className="tool-compact-label">{WRITE_LABEL}</span>
            <span className="tool-compact-path" title={filePath}>
              {filePath}
            </span>
            {duration !== undefined && duration > 0 && (
              <span className="tool-block-duration">{duration}ms</span>
            )}
          </div>
          <div className="tool-block-content">
            <div className="tool-block-section">
              <div className="tool-block-section-title tool-block-section-error">错误</div>
              <pre className="tool-block-error">{error}</pre>
            </div>
          </div>
        </div>
      );
    }

    // 正常显示 DiffBlock
    return (
      <DiffBlock
        filePath={filePath}
        oldContent={oldContent}
        newContent={newContent}
        language={getLanguageFromPath(filePath)}
        onApply={handleApply}
        onReject={handleReject}
        onOpenInEditor={handleOpenInEditor}
        isApplied={isApplied}
        isApplying={isApplying}
        isRejected={isRejected}
        showActions={status !== "running"}
      />
    );
  },
);

WriteFileToolBlock.displayName = "WriteFileToolBlock";
