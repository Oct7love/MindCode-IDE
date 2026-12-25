/**
 * AI 面板的兜底守卫：真正被渲染的那一组组件里没有图标字形；
 * 它们的样式表（加上 markdown.css）不写颜色字面量。旧的全局 ai-panel.css 已删除，不得再出现。
 *
 * “被渲染”按 JSX 用法从 AIPanel.tsx 出发推出来，而不是按 import——
 * AIPanel/index.ts 还导出着一些没人渲染的旧组件，不能算进来，也不该让它们蒙混过关。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { iconGlyphs, readText, stripComments } from "./css-helpers";

const DIR = "src/renderer/components/AIPanel";
const ROOT = path.resolve(__dirname, "../../../..");

function stripCode(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

/** 从 AIPanel.tsx 出发，沿 JSX 里用到的组件名找到的文件（只在 AIPanel 目录和 MarkdownRenderer 里找） */
function renderedFiles(): string[] {
  const candidates = [
    ...fs
      .readdirSync(path.join(ROOT, DIR))
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => `${DIR}/${name}`),
    "src/renderer/components/MarkdownRenderer.tsx",
  ];
  const source = Object.fromEntries(candidates.map((file) => [file, stripCode(readText(file))]));
  const definedIn = new Map<string, string>();
  for (const [file, text] of Object.entries(source)) {
    for (const m of text.matchAll(/export (?:const|function) ([A-Z]\w+)/g))
      definedIn.set(m[1], file);
  }
  const seen = new Set<string>();
  const queue = [`${DIR}/AIPanel.tsx`];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const m of source[file].matchAll(/<([A-Z]\w+)[\s/>]/g)) {
      const target = definedIn.get(m[1]);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return [...seen].sort();
}

/** 一个组件文件直接引入的样式表 */
function stylesOf(file: string): string[] {
  const dir = path.posix.dirname(file);
  return [...readText(file).matchAll(/import "(\.[^"]+\.css)";/g)].map((m) =>
    path.posix.normalize(`${dir}/${m[1]}`),
  );
}

const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g;

describe("AI 面板", () => {
  const files = renderedFiles();

  it("渲染路径包含面板的主要组件（否则下面的检查是空的）", () => {
    for (const name of [
      "AIPanel",
      "UnifiedChatView",
      "ChatComposer",
      "ModeSelector",
      "ModelPicker",
      "AssistantMessage",
      "UserMessageBlock",
      "ToolTrail",
      "ToolBlock",
      "ThinkingBlock",
      "EmptyState",
      "ContextPicker",
      "ConversationList",
      "PendingChanges",
    ]) {
      expect(files, name).toContain(`${DIR}/${name}.tsx`);
    }
    expect(files).toContain("src/renderer/components/MarkdownRenderer.tsx");
  });

  it("被渲染的组件里没有图标字形", () => {
    const offenders = files
      .map((file) => [file, [...new Set(iconGlyphs(stripCode(readText(file))))].join("")])
      .filter(([, glyphs]) => glyphs.length > 0);
    expect(offenders).toEqual([]);
  });

  it("旧的全局样式表 ai-panel.css 已经删除（里面全是早已不存在的元素的规则）", () => {
    expect(fs.existsSync(path.join(ROOT, "src/renderer/styles/ai-panel.css"))).toBe(false);
  });

  it("它们的样式表不写颜色字面量", () => {
    const sheets = new Set<string>(["src/renderer/styles/markdown.css"]);
    for (const file of files) for (const sheet of stylesOf(file)) sheets.add(sheet);
    const offenders = [...sheets]
      .sort()
      .map((sheet) => [sheet, (stripComments(readText(sheet)).match(COLOR_LITERAL) ?? []).length])
      .filter(([, count]) => count !== 0);
    expect(offenders).toEqual([]);
  });
});
