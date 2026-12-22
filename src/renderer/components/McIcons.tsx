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
  More: icon(
    <>
      <circle cx="6" cy="12" r="0.9" />
      <circle cx="12" cy="12" r="0.9" />
      <circle cx="18" cy="12" r="0.9" />
    </>,
  ),
  ChevronDown: icon(<path d="M6.5 9.5 12 15l5.5-5.5" />),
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
  File: icon(
    <>
      <path d="M13.5 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
      <path d="M13.5 3.5v5h5" />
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
  Sparkle: icon(
    <path d="M12 4c.6 4.2 3.8 7.4 8 8-4.2.6-7.4 3.8-8 8-.6-4.2-3.8-7.4-8-8 4.2-.6 7.4-3.8 8-8z" />,
  ),
  Dot: icon(<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />),
} satisfies Record<string, React.FC<McIconProps>>;

export type McIconName = keyof typeof McIcons;
