/**
 * 旧变量名只在 legacy-bridge.css 里定义一次；引用到的变量都有定义；
 * 互相覆盖的旧样式层和从未加载的文件已经删除。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import {
  customProps,
  readText,
  reachableCss,
  reachableFiles,
  rootVars,
  stripComments,
  topLevelBlocks,
} from "./css-helpers";

const TOKENS_FILE = "src/renderer/styles/tokens.css";
const BRIDGE_FILE = "src/renderer/styles/legacy-bridge.css";
/** 主题运行时按主题写入内联变量，这两个文件里的变量名不算“组件自己设置的” */
const THEME_RUNTIME = ["src/renderer/utils/themes.ts", "src/renderer/utils/theme-presets.ts"];

const REMOVED = [
  "design-tokens.css",
  "chat-tokens.css",
  "cursor-theme.css",
  "vscode-theme.css",
  "design-system-v2.css",
  "variables.css",
  "variable-aliases.css",
  "base.css",
  "index.css",
  "cursor-premium.css",
  "theme-sync.css",
];

const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|(?<![\w-])(white|black)(?![\w-])/g;

/** 允许保留颜色字面量的选择器：文件类型色、语法色，以及规格 A.1 固定不随主题变化的 Windows 关闭按钮悬停色 */
function allowsColorLiteral(file: string, selector: string): boolean {
  if (
    file === "src/renderer/components/TitleBar.css" &&
    selector === ".window-control--close:hover"
  ) {
    return true;
  }
  return selector
    .split(",")
    .map((s) => s.trim())
    .every((s) => /^\.(file-icon|syntax)-[\w-]+$/.test(s));
}

/** 选择器整体是全局作用域：:root / html / body / 单独的 [data-theme…]，或它们的逗号组合 */
function isGlobalSelector(selector: string): boolean {
  return selector
    .split(",")
    .map((part) => part.trim())
    .every((part) => /^(:root|html|body|\[data-theme[^\]]*\])$/.test(part));
}

describe("旧变量名的定义位置", () => {
  it("全局作用域的变量只在 tokens.css 和 legacy-bridge.css 里定义", () => {
    const offenders: string[] = [];
    for (const file of reachableCss()) {
      if (file === TOKENS_FILE || file === BRIDGE_FILE) continue;
      for (const block of topLevelBlocks(readText(file))) {
        if (!isGlobalSelector(block.selector)) continue;
        const names = Object.keys(customProps(block.body));
        if (names.length > 0) offenders.push(`${file} { ${block.selector} } ×${names.length}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("legacy-bridge.css 不定义 --mc-*，也不重复定义同一个名字", () => {
    const text = stripComments(readText(BRIDGE_FILE));
    const names = [...text.matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)].map((m) => m[1]);
    expect(names.filter((name) => name.startsWith("--mc-"))).toEqual([]);
    const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
    expect([...new Set(duplicates)]).toEqual([]);
  });

  it("旧覆盖层与从未加载的旧样式文件已删除", () => {
    const stylesDir = path.join(process.cwd(), "src/renderer/styles");
    expect(REMOVED.filter((name) => fs.existsSync(path.join(stylesDir, name)))).toEqual([]);
  });

  it("可达样式表除定义处、文件类型色、语法色与规格 A.1 关闭按钮外不写颜色字面量", () => {
    const offenders: string[] = [];
    for (const file of reachableCss()) {
      if (file === TOKENS_FILE || file === BRIDGE_FILE) continue;
      for (const block of topLevelBlocks(readText(file))) {
        if (allowsColorLiteral(file, block.selector)) continue;
        const hits = block.body.match(COLOR_LITERAL);
        if (hits && hits.length > 0) {
          offenders.push(`${file} { ${block.selector} } ×${hits.length}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("变量引用", () => {
  it("引用到的变量都有定义：tokens.css、legacy-bridge.css，或组件自己设置", () => {
    const global = new Set([
      ...Object.keys(rootVars(readText(TOKENS_FILE))),
      ...Object.keys(rootVars(readText(BRIDGE_FILE))),
    ]);
    const files = reachableFiles();

    // 组件通过内联样式或 setProperty 设置的变量（主题运行时除外）
    const setByScript = new Set<string>();
    for (const file of files) {
      if (!/\.tsx?$/.test(file) || THEME_RUNTIME.includes(file)) continue;
      for (const m of readText(file).matchAll(/["'`](--[\w-]+)["'`]/g)) setByScript.add(m[1]);
    }

    const missing = new Set<string>();
    for (const file of files) {
      const raw = readText(file);
      const text = file.endsWith(".css") ? stripComments(raw) : raw;
      const local = new Set([...text.matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)].map((m) => m[1]));
      for (const m of text.matchAll(/var\(\s*(--[\w-]+)/g)) {
        const name = m[1];
        if (name.startsWith("--tw-")) continue; // Tailwind 内部变量
        if (global.has(name) || local.has(name) || setByScript.has(name)) continue;
        missing.add(`${name} (${file})`);
      }
    }
    expect([...missing].sort()).toEqual([]);
  });
});
