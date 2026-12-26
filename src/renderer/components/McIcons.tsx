/**
 * MindCode 的线性图标：24 网格、1.55 描边、圆头圆角、颜色跟随文字。
 * 新界面只用这里的图标，不用 Emoji 或符号字形；需要新图标就加到这个文件里。
 */
import React from "react";

export interface McIconProps {
  size?: number;
  className?: string;
}

function icon(children: React.ReactNode): React.FC<McIconProps> {
  const Icon: React.FC<McIconProps> = ({ size = 18, className }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.55}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
  return Icon;
}

/** Windows / Linux 窗口按钮：10 网格、1px 直线，贴近系统原生样式 */
function windowGlyph(children: React.ReactNode): React.FC<McIconProps> {
  const Icon: React.FC<McIconProps> = ({ size = 10, className }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 10 10"
      fill="none"
      stroke="currentColor"
      strokeWidth={1}
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
  return Icon;
}

const BRANCH = (
  <>
    <circle cx="7" cy="6.5" r="1.9" />
    <circle cx="7" cy="17.5" r="1.9" />
    <circle cx="17" cy="8.5" r="1.9" />
    <path d="M7 8.4v7.2" />
    <path d="M17 10.4c0 3.3-3.3 4.2-8.1 4.9" />
  </>
);

export const McIcons = {
  Files: icon(
    <>
      <path d="M14.5 3.5H9A1.5 1.5 0 0 0 7.5 5v10.5A1.5 1.5 0 0 0 9 17h8.5a1.5 1.5 0 0 0 1.5-1.5V8z" />
      <path d="M14.5 3.5V8H19" />
      <path d="M7.5 7H6A1.5 1.5 0 0 0 4.5 8.5V19A1.5 1.5 0 0 0 6 20.5h8a1.5 1.5 0 0 0 1.5-1.5v-2" />
    </>,
  ),
  Search: icon(
    <>
      <circle cx="11" cy="11" r="6.25" />
      <path d="M15.6 15.6 20 20" />
    </>,
  ),
  SourceControl: icon(BRANCH),
  GitBranch: icon(BRANCH),
  Debug: icon(
    <>
      <path d="M9.5 5.5 19.5 12l-10 6.5z" />
      <circle cx="6" cy="17.5" r="2.25" />
    </>,
  ),
  Extensions: icon(
    <>
      <rect x="4" y="4.5" width="6.5" height="6.5" rx="1.3" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.3" />
      <rect x="13" y="13.5" width="6.5" height="6.5" rx="1.3" />
      <rect x="14" y="3.5" width="6.5" height="6.5" rx="1.3" />
    </>,
  ),
  Settings: icon(
    <>
      <path d="M10.54 5.67 10.88 3.47h2.24l.34 2.2 1.98.82 1.8-1.31 1.58 1.58-1.31 1.8.82 1.98 2.2.34v2.24l-2.2.34-.82 1.98 1.31 1.8-1.58 1.58-1.8-1.31-1.98.82-.34 2.2h-2.24l-.34-2.2-1.98-.82-1.8 1.31-1.58-1.58 1.31-1.8-.82-1.98-2.2-.34v-2.24l2.2-.34.82-1.98-1.31-1.8 1.58-1.58 1.8 1.31z" />
      <circle cx="12" cy="12" r="2.75" />
    </>,
  ),
  Menu: icon(<path d="M4.5 7.5h15M4.5 12h15M4.5 16.5h15" />),
  PanelLeft: icon(
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.2" />
      <path d="M9.5 4.5v15" />
    </>,
  ),
  PanelBottom: icon(
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.2" />
      <path d="M3.5 14h17" />
    </>,
  ),
  PanelRight: icon(
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.2" />
      <path d="M14.5 4.5v15" />
    </>,
  ),
  WindowMinimize: windowGlyph(<path d="M1 5.5h8" />),
  WindowMaximize: windowGlyph(<rect x="1.5" y="1.5" width="7" height="7" />),
  WindowRestore: windowGlyph(
    <>
      <rect x="1.5" y="3.5" width="5" height="5" />
      <path d="M3.5 3.5v-2h5v5h-2" />
    </>,
  ),
  WindowClose: windowGlyph(<path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />),
  Plus: icon(<path d="M12 5.5v13M5.5 12h13" />),
  Close: icon(<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />),
  History: icon(
    <>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M12 7.5V12l3 2" />
    </>,
  ),
  Minus: icon(<path d="M5.5 12h13" />),
  Rows: icon(<path d="M5 7h14M5 12h14M5 17h14" />),
  Columns: icon(
    <>
      <rect x="4.5" y="5.5" width="6" height="13" rx="1.2" />
      <rect x="13.5" y="5.5" width="6" height="13" rx="1.2" />
    </>,
  ),
  Code: icon(<path d="M9 7.5 4.5 12 9 16.5M15 7.5l4.5 4.5-4.5 4.5" />),
  CodeSlash: icon(<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5.5l-3 13" />),
  Hash: icon(<path d="M9.5 4.5l-2 15M16.5 4.5l-2 15M5 9h15M4 15h15" />),
  Flask: icon(
    <>
      <path d="M9.5 3.5v6L4.8 18a1.7 1.7 0 0 0 1.5 2.5h11.4a1.7 1.7 0 0 0 1.5-2.5l-4.7-8.5v-6" />
      <path d="M8 3.5h8M7.5 14.5h9" />
    </>,
  ),
  More: icon(
    <>
      <circle cx="6" cy="12" r="0.9" />
      <circle cx="12" cy="12" r="0.9" />
      <circle cx="18" cy="12" r="0.9" />
    </>,
  ),
  ChevronDown: icon(<path d="M6.5 9.5 12 15l5.5-5.5" />),
  ChevronLeft: icon(<path d="M14.5 6.5L9 12l5.5 5.5" />),
  ChevronRight: icon(<path d="M9.5 6.5 15 12l-5.5 5.5" />),
  Terminal: icon(
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2.2" />
      <path d="M7.5 10l3 2.5-3 2.5" />
      <path d="M12.5 15h4" />
    </>,
  ),
  Warning: icon(
    <>
      <path d="M12 4.5 20.5 19h-17z" />
      <path d="M12 10v4" />
      <path d="M12 16.6v.01" />
    </>,
  ),
  ErrorCircle: icon(
    <>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6" />
    </>,
  ),
  Check: icon(<path d="M5.5 12.5l4.2 4.2 8.8-9.2" />),
  Refresh: icon(
    <>
      <path d="M19 12a7 7 0 1 1-2.05-4.95" />
      <path d="M19.5 4.5V8H16" />
    </>,
  ),
  FilePlus: icon(
    <>
      <path d="M13.5 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
      <path d="M13.5 3.5v5h5" />
      <path d="M12 12v5M9.5 14.5h5" />
    </>,
  ),
  FolderPlus: icon(
    <>
      <path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.2l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z" />
      <path d="M12 10.5v5M9.5 13h5" />
    </>,
  ),
  CollapseAll: icon(
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="1.6" />
      <path d="M5.5 15.5h-.5A1.5 1.5 0 0 1 3.5 14V5A1.5 1.5 0 0 1 5 3.5h9A1.5 1.5 0 0 1 15.5 5v.5" />
      <path d="M11.5 14h5" />
    </>,
  ),
  /** 上下展开：差异里收起的部分 */
  Unfold: icon(
    <>
      <path d="M8 8l4-4 4 4" />
      <path d="M8 16l4 4 4-4" />
      <path d="M4.5 12h15" />
    </>,
  ),
  File: icon(
    <>
      <path d="M13.5 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
      <path d="M13.5 3.5v5h5" />
    </>,
  ),
  FileText: icon(
    <>
      <path d="M13.5 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
      <path d="M13.5 3.5v5h5M9 13h6M9 16.5h4" />
    </>,
  ),
  Folder: icon(
    <path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.2l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z" />,
  ),
  FolderOpen: icon(
    <>
      <path d="M3.5 17V7A1.5 1.5 0 0 1 5 5.5h4.2l2 2.2H18a1.5 1.5 0 0 1 1.5 1.5v1.3" />
      <path d="M3.5 17l2.1-5.6a1.4 1.4 0 0 1 1.3-.9h13a1 1 0 0 1 .95 1.3l-1.8 5.7a1.4 1.4 0 0 1-1.3 1H5a1.5 1.5 0 0 1-1.5-1.5z" />
    </>,
  ),
  MessagePlus: icon(
    <>
      <path d="M20.5 11.5v3A2.5 2.5 0 0 1 18 17h-6.2l-4.3 3.2V17H6a2.5 2.5 0 0 1-2.5-2.5v-7A2.5 2.5 0 0 1 6 5h7" />
      <path d="M18.5 3.5v6M15.5 6.5h6" />
    </>,
  ),
  Activity: icon(<path d="M3.5 12h3.6l2.4-6 4.4 12 2.5-6h4.1" />),
  Trash: icon(
    <>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
      <path d="M6.5 7l.8 11.1A1.5 1.5 0 0 0 8.8 19.5h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7" />
      <path d="M10.2 10.5v5.5M13.8 10.5v5.5" />
    </>,
  ),
  Info: icon(
    <>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M12 11v5" />
      <path d="M12 8v.01" />
    </>,
  ),
  At: icon(
    <>
      <circle cx="12" cy="12" r="3.25" />
      <path d="M15.25 8.75v4.4a2.3 2.3 0 0 0 4.6 0V12a7.85 7.85 0 1 0-3.1 6.25" />
    </>,
  ),
  Image: icon(
    <>
      <rect x="3.75" y="4.75" width="16.5" height="14.5" rx="2" />
      <circle cx="8.75" cy="9.5" r="1.5" />
      <path d="M4.5 17l4.6-4.4 3.4 3.1 2.6-2.4 4.4 4.1" />
    </>,
  ),
  ArrowUp: icon(
    <>
      <path d="M12 19V5.5" />
      <path d="M6.25 11L12 5.25 17.75 11" />
    </>,
  ),
  /** 写进文件：向下的箭头落到一条线上 */
  Insert: icon(
    <>
      <path d="M12 4.5v10" />
      <path d="M7.5 10.5l4.5 4.5 4.5-4.5" />
      <path d="M5 19.5h14" />
    </>,
  ),
  ArrowDown: icon(
    <>
      <path d="M12 5v13.5" />
      <path d="M6.25 13L12 18.75 17.75 13" />
    </>,
  ),
  Stop: icon(<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" />),
  Copy: icon(
    <>
      <rect x="8.75" y="8.75" width="11" height="11" rx="2" />
      <path d="M15.25 8.75V6.25a1.5 1.5 0 0 0-1.5-1.5h-7.5a1.5 1.5 0 0 0-1.5 1.5v7.5a1.5 1.5 0 0 0 1.5 1.5h2.5" />
    </>,
  ),
  Paste: icon(
    <>
      <rect x="5.5" y="5" width="13" height="15.5" rx="1.6" />
      <path d="M9 5V4.5A1 1 0 0 1 10 3.5h4a1 1 0 0 1 1 1V5a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 9 5z" />
      <path d="M9 11.5h6M9 15h4" />
    </>,
  ),
  Pencil: icon(
    <>
      <path d="M4.75 19.25l.9-3.9L15.9 5.1a1.75 1.75 0 0 1 2.5 0l.5.5a1.75 1.75 0 0 1 0 2.5L8.65 18.35z" />
      <path d="M14.25 6.75l3 3" />
    </>,
  ),
  Globe: icon(
    <>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M3.75 12h16.5" />
      <path d="M12 3.75c2.4 2.3 3.6 5.05 3.6 8.25s-1.2 5.95-3.6 8.25c-2.4-2.3-3.6-5.05-3.6-8.25s1.2-5.95 3.6-8.25z" />
    </>,
  ),
  Book: icon(
    <>
      <path d="M5.25 5.5A1.75 1.75 0 0 1 7 3.75h11.75v13.5H7A1.75 1.75 0 0 0 5.25 19z" />
      <path d="M5.25 19A1.75 1.75 0 0 0 7 20.25h11.75" />
      <path d="M9.5 8H15" />
    </>,
  ),
  Braces: icon(
    <>
      <path d="M9 4.75c-1.8 0-2.5.8-2.5 2.4v2.2c0 1.3-.6 2.1-1.75 2.65 1.15.55 1.75 1.35 1.75 2.65v2.2c0 1.6.7 2.4 2.5 2.4" />
      <path d="M15 4.75c1.8 0 2.5.8 2.5 2.4v2.2c0 1.3.6 2.1 1.75 2.65-1.15.55-1.75 1.35-1.75 2.65v2.2c0 1.6-.7 2.4-2.5 2.4" />
    </>,
  ),
  TextSelect: icon(
    <>
      <path d="M12 6.75v10.5" />
      <path d="M9.75 5.25c1.2 0 2.25.5 2.25 1.5 0-1 1.05-1.5 2.25-1.5" />
      <path d="M9.75 18.75c1.2 0 2.25-.5 2.25-1.5 0 1 1.05 1.5 2.25 1.5" />
      <path d="M5.25 9.5v5M18.75 9.5v5" />
    </>,
  ),
  Diff: icon(
    <>
      <path d="M12 4.5v7" />
      <path d="M8.5 8h7" />
      <path d="M8.5 17h7" />
    </>,
  ),
  Undo: icon(
    <>
      <path d="M8.5 5.25L4.75 9l3.75 3.75" />
      <path d="M5.25 9h8.5a5 5 0 0 1 0 10H9.5" />
    </>,
  ),
  Infinity: icon(
    <path d="M12 12c-1.6-2.4-3.2-3.6-4.9-3.6a3.6 3.6 0 0 0 0 7.2c1.7 0 3.3-1.2 4.9-3.6zm0 0c1.6 2.4 3.2 3.6 4.9 3.6a3.6 3.6 0 0 0 0-7.2c-1.7 0-3.3 1.2-4.9 3.6z" />,
  ),
  ListChecks: icon(
    <>
      <path d="M4.5 7.25l1.6 1.6L9 5.75" />
      <path d="M4.5 15.75l1.6 1.6 2.9-3.1" />
      <path d="M12.5 7.5h7M12.5 16h7" />
    </>,
  ),
  Bug: icon(
    <>
      <rect x="8" y="8.25" width="8" height="10.5" rx="4" />
      <path d="M9.5 8.25a2.5 2.5 0 0 1 5 0" />
      <path d="M4.75 13.5H8M16 13.5h3.25M5.5 8.5l2.9 1.9M18.5 8.5l-2.9 1.9M5.5 18.75l2.9-2M18.5 18.75l-2.9-2" />
    </>,
  ),
  Message: icon(
    <path d="M5.75 4.75h12.5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.25 3v-3h-1a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" />,
  ),
  Brain: icon(
    <>
      <path d="M9.5 4.75a2.75 2.75 0 0 0-2.7 3.3 3 3 0 0 0-1.3 5 3 3 0 0 0 2 4.7 2.5 2.5 0 0 0 4.5-1.5V7.25a2.5 2.5 0 0 0-2.5-2.5z" />
      <path d="M14.5 4.75a2.75 2.75 0 0 1 2.7 3.3 3 3 0 0 1 1.3 5 3 3 0 0 1-2 4.7 2.5 2.5 0 0 1-4.5-1.5V7.25a2.5 2.5 0 0 1 2.5-2.5z" />
    </>,
  ),
  Sparkle: icon(
    <path d="M12 4c.6 4.2 3.8 7.4 8 8-4.2.6-7.4 3.8-8 8-.6-4.2-3.8-7.4-8-8 4.2-.6 7.4-3.8 8-8z" />,
  ),
  Dot: icon(<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />),
  Play: icon(<path d="M8 5.5 18.5 12 8 18.5z" />),
  Pause: icon(<path d="M9.25 6.5v11M14.75 6.5v11" />),
  StepOver: icon(
    <>
      <path d="M5.5 12.5a6 6 0 0 1 12 0" />
      <path d="M14.25 9.5l3.25 3.25 3.25-3.25" />
      <circle cx="11.5" cy="17.75" r="1.5" fill="currentColor" stroke="none" />
    </>,
  ),
  StepInto: icon(
    <>
      <path d="M12 4.75v9" />
      <path d="M8.25 10.25 12 14l3.75-3.75" />
      <circle cx="12" cy="18.5" r="1.5" fill="currentColor" stroke="none" />
    </>,
  ),
  StepOut: icon(
    <>
      <path d="M12 14V5" />
      <path d="M8.25 8.5 12 4.75l3.75 3.75" />
      <circle cx="12" cy="18.5" r="1.5" fill="currentColor" stroke="none" />
    </>,
  ),
  Restart: icon(
    <>
      <path d="M19 12a7 7 0 1 1-2.05-4.95" />
      <path d="M19.5 4.5V8H16" />
      <path d="M10.75 9.5 14.75 12l-4 2.5z" fill="currentColor" />
    </>,
  ),
} satisfies Record<string, React.FC<McIconProps>>;

export type McIconName = keyof typeof McIcons;
