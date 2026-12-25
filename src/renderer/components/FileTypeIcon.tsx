/**
 * FileTypeIcon - 文件图标。图形按类型分，颜色按扩展名分：只靠颜色时，色弱或扫一眼都分不清。
 */
import React from "react";
import { getFileColor } from "./icons";
import { McIcons, type McIconProps } from "./McIcons";
import "./FileTypeIcon.css";

export type FileKind = "code" | "test" | "markup" | "style" | "config" | "doc" | "image" | "other";

const ICONS: Record<FileKind, React.FC<McIconProps>> = {
  code: McIcons.CodeSlash,
  test: McIcons.Flask,
  markup: McIcons.Code,
  style: McIcons.Hash,
  config: McIcons.Braces,
  doc: McIcons.FileText,
  image: McIcons.Image,
  other: McIcons.File,
};

const EXTENSIONS: Record<Exclude<FileKind, "test" | "other">, string> = {
  code: "ts tsx js jsx mjs cjs mts cts py go rs java c h cc cpp hpp cs rb php swift kt scala dart lua vue svelte sh bash zsh sql",
  markup: "html htm xml",
  style: "css scss sass less",
  config: "json jsonc yaml yml toml ini env lock gitignore gitattributes npmrc editorconfig",
  doc: "md mdx txt rst",
  image: "png jpg jpeg gif svg webp ico bmp avif",
};

const KIND_BY_EXTENSION = new Map<string, FileKind>(
  Object.entries(EXTENSIONS).flatMap(([kind, list]) =>
    list.split(" ").map((ext): [string, FileKind] => [ext, kind as FileKind]),
  ),
);

export function fileKind(name: string): FileKind {
  const lower = name.toLowerCase();
  if (/[._](test|spec)\.\w+$/.test(lower)) return "test";
  if (lower === "dockerfile" || lower === "makefile") return "config";
  return KIND_BY_EXTENSION.get(lower.split(".").pop() ?? "") ?? "other";
}

interface FileTypeIconProps {
  name: string;
  size?: number;
  /** 不上色，跟随旁边文字的颜色 */
  plain?: boolean;
}

export const FileTypeIcon: React.FC<FileTypeIconProps> = ({ name, size = 14, plain }) => {
  const Icon = ICONS[fileKind(name)];
  const style = plain ? undefined : ({ "--file-color": getFileColor(name) } as React.CSSProperties);
  return (
    <span className="file-type-icon" style={style}>
      <Icon size={size} />
    </span>
  );
};
