/**
 * AI 面板里“按名字取图标”的地方集中在这里：工具调用、上下文类型、对话模式。
 * 图标都来自 McIcons，不用 Emoji 或符号字形。
 */
import type React from "react";
import type { AIMode } from "../../stores";
import { McIcons, type McIconProps } from "../McIcons";

type Icon = React.FC<McIconProps>;

/** verb 用在收起后的汇总里（“读取 tasks.ts”），没写就用 label */
const TOOLS: Record<string, { Icon: Icon; label: string; verb?: string }> = {
  workspace_listDir: { Icon: McIcons.Folder, label: "列出目录", verb: "查看" },
  workspace_readFile: { Icon: McIcons.File, label: "读取文件", verb: "读取" },
  workspace_writeFile: { Icon: McIcons.Pencil, label: "写入文件", verb: "写入" },
  workspace_search: { Icon: McIcons.Search, label: "搜索" },
  codebase_semantic: { Icon: McIcons.Search, label: "语义搜索" },
  editor_getActiveFile: { Icon: McIcons.File, label: "当前文件" },
  isolated_test: { Icon: McIcons.Check, label: "隔离测试", verb: "测试" },
  terminal_execute: { Icon: McIcons.Terminal, label: "终端", verb: "运行" },
  git_status: { Icon: McIcons.GitBranch, label: "Git 状态" },
  git_diff: { Icon: McIcons.Diff, label: "Git 差异" },
};

/** 工具调用的图标；不认识的工具用通用图标 */
export function toolIcon(name: string): Icon {
  return TOOLS[name]?.Icon ?? McIcons.Sparkle;
}

/** 工具调用的显示名；不认识的工具把下划线换成空格原样显示 */
export function toolLabel(name: string): string {
  return TOOLS[name]?.label ?? name.replace(/_/g, " ");
}

/** 汇总里用的动词；不认识的工具用显示名 */
export function toolVerb(name: string): string {
  return TOOLS[name]?.verb ?? toolLabel(name);
}

const CONTEXTS: Record<string, Icon> = {
  file: McIcons.File,
  selection: McIcons.TextSelect,
  folder: McIcons.Folder,
  symbol: McIcons.Braces,
  error: McIcons.Warning,
  terminal: McIcons.Terminal,
  diff: McIcons.Diff,
  codebase: McIcons.Search,
  web: McIcons.Globe,
  docs: McIcons.Book,
  git: McIcons.GitBranch,
};

/** 上下文（@ 引用）类型的图标；不认识的类型按文件处理 */
export function contextIcon(type: string): Icon {
  return CONTEXTS[type] ?? McIcons.File;
}

/** 对话模式，按菜单里的显示顺序 */
export const MODE_OPTIONS: { mode: AIMode; label: string; Icon: Icon }[] = [
  { mode: "agent", label: "Agent", Icon: McIcons.Infinity },
  { mode: "plan", label: "Plan", Icon: McIcons.ListChecks },
  { mode: "debug", label: "Debug", Icon: McIcons.Bug },
  { mode: "chat", label: "Ask", Icon: McIcons.Message },
];
