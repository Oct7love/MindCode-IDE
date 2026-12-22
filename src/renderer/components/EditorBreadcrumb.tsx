/**
 * EditorBreadcrumb - 标签栏下方的路径面包屑：当前文件相对工作区的各级目录。
 */
import React from "react";
import { McIcons } from "./McIcons";
import "./EditorTabs.css";

/** 超过这个段数时折叠中间，保留第一段和最后两段 */
const MAX_SEGMENTS = 4;
const ELLIPSIS = "…";

function toSegments(path: string): string[] {
  return path.split(/[/\\]/).filter(Boolean);
}

/** 文件在工作区内时返回相对路径的各段，否则只返回文件名 */
export function breadcrumbSegments(filePath: string, workspaceRoot: string | null): string[] {
  const file = toSegments(filePath);
  if (!workspaceRoot) return file.slice(-1);
  const root = toSegments(workspaceRoot);
  const inside = file.length > root.length && root.every((segment, i) => segment === file[i]);
  return inside ? file.slice(root.length) : file.slice(-1);
}

interface EditorBreadcrumbProps {
  filePath: string;
  workspaceRoot: string | null;
}

export const EditorBreadcrumb: React.FC<EditorBreadcrumbProps> = ({ filePath, workspaceRoot }) => {
  const all = breadcrumbSegments(filePath, workspaceRoot);
  const shown = all.length > MAX_SEGMENTS ? [all[0], ELLIPSIS, ...all.slice(-2)] : all;

  return (
    <nav className="breadcrumb" aria-label="文件路径" title={all.join(" / ")}>
      {shown.map((segment, index) => (
        <React.Fragment key={`${index}-${segment}`}>
          {index > 0 && <McIcons.ChevronRight size={10} className="breadcrumb-separator" />}
          <span
            className={`breadcrumb-item${index === shown.length - 1 ? " breadcrumb-item--current" : ""}`}
          >
            {segment}
          </span>
        </React.Fragment>
      ))}
    </nav>
  );
};
