/**
 * 文件树的右键菜单。打开时焦点进入菜单，方向键移动、回车执行、Esc 或点外面关闭。
 * 不写快捷键：文件树上还没有绑定复制、粘贴、重命名、删除的按键。
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { McIcons, type McIconProps } from "./McIcons";
import "./FileContextMenu.css";

interface MenuItem {
  label: string;
  Icon: React.FC<McIconProps>;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
}

interface FileContextMenuProps {
  isOpen: boolean;
  position: { x: number; y: number };
  targetPath: string;
  targetName: string;
  isFolder: boolean;
  isWorkspaceRoot?: boolean;
  onClose: () => void;
  onNewFile: (parentPath: string) => void;
  onNewFolder: (parentPath: string) => void;
  onRename: (path: string, name: string) => void;
  onDelete: (path: string, name: string, isFolder: boolean) => void;
  onCopy: (path: string) => void;
  onPaste: (targetPath: string) => void;
  hasCopiedPath: boolean;
}

/** 菜单与窗口边缘至少隔这么多 */
const EDGE = 8;

const Menu: React.FC<Omit<FileContextMenuProps, "isOpen">> = ({
  position,
  targetPath,
  targetName,
  isFolder,
  isWorkspaceRoot,
  onClose,
  onNewFile,
  onNewFolder,
  onRename,
  onDelete,
  onCopy,
  onPaste,
  hasCopiedPath,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: position.x, top: position.y });

  // 放不下时往回挪，按菜单真实的大小算
  useLayoutEffect(() => {
    const rect = menuRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPlace({
      left: Math.max(EDGE, Math.min(position.x, window.innerWidth - rect.width - EDGE)),
      top: Math.max(EDGE, Math.min(position.y, window.innerHeight - rect.height - EDGE)),
    });
  }, [position.x, position.y]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menuRef.current?.focus();
    return () => previous?.focus();
  }, []);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent): void => {
      if (!menuRef.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [onClose]);

  const parentPath = isFolder ? targetPath : targetPath.replace(/[/\\][^/\\]+$/, "");
  const groups: MenuItem[][] = [
    [
      { label: "新建文件", Icon: McIcons.FilePlus, run: () => onNewFile(parentPath) },
      { label: "新建文件夹", Icon: McIcons.FolderPlus, run: () => onNewFolder(parentPath) },
    ],
    [
      { label: "复制", Icon: McIcons.Copy, run: () => onCopy(targetPath) },
      {
        label: "粘贴",
        Icon: McIcons.Paste,
        run: () => onPaste(targetPath),
        disabled: !hasCopiedPath || !isFolder,
      },
    ],
    [
      {
        label: "重命名",
        Icon: McIcons.Pencil,
        run: () => onRename(targetPath, targetName),
        disabled: isWorkspaceRoot,
      },
      {
        label: "删除",
        Icon: McIcons.Trash,
        run: () => onDelete(targetPath, targetName, isFolder),
        danger: true,
        disabled: isWorkspaceRoot,
      },
    ],
  ];

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === "Tab") e.preventDefault();
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("button:enabled") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next = e.key === "ArrowDown" ? at + 1 : at - 1;
    if (next >= items.length) next = 0;
    if (next < 0) next = items.length - 1;
    items[next]?.focus();
  };

  return (
    <div
      ref={menuRef}
      className="file-menu"
      role="menu"
      aria-label={targetName}
      tabIndex={-1}
      style={place}
      onKeyDown={onKeyDown}
    >
      {groups.map((items) => (
        <div key={items[0].label} className="file-menu-group" role="group">
          {items.map(({ label, Icon, run, danger, disabled }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={`file-menu-item${danger ? " danger" : ""}`}
              disabled={disabled}
              onMouseEnter={(e) => e.currentTarget.focus()}
              onClick={() => {
                run();
                onClose();
              }}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
};

export const FileContextMenu: React.FC<FileContextMenuProps> = ({ isOpen, ...props }) =>
  isOpen ? <Menu key={`${props.position.x},${props.position.y}`} {...props} /> : null;

export default FileContextMenu;
