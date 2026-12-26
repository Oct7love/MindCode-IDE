/**
 * 把 Monaco 自己的界面文字（右键菜单、查找栏、补全提示……）换成中文。
 *
 * Monaco 的 npm 包带有官方译文，但只能配合它的 AMD 构建使用：译文按编号存放，而我们用的 ESM 构建里
 * 只有英文原文。好在同一个包的 dev 构建里既有编号又有原文，拿它把两边对上，在打包时写进 nls.js。
 * 不加依赖，也不手抄译文；升级 Monaco 之后对不上会直接报错。
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";

type MessageTable = Record<string, string>;

/** 原文 → 译文。同一句原文有几个编号时用第一个 */
export function buildMessageTable(devBundle: string, chineseBundle: string): MessageTable {
  // 译文文件是一段 AMD 模块，执行后把数组挂在全局上
  const sandbox: { define: (deps: unknown, run: () => void) => void; [key: string]: unknown } = {
    define: (_deps, run) => run(),
  };
  vm.runInNewContext(chineseBundle, sandbox);
  const translations = sandbox._VSCODE_NLS_MESSAGES as (string | undefined)[];

  const table: MessageTable = {};
  const found = new Set<number>();
  // 两种写法：localize(12, "…") 和 (0, nls.localize)(12, "…")
  const calls =
    /localize2?\)?\(\s*(\d+)\s*,\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
  for (const [, index, literal] of devBundle.matchAll(calls)) {
    const original = vm.runInNewContext(literal) as string;
    const translated = translations[Number(index)];
    found.add(Number(index));
    if (translated && !Object.hasOwn(table, original)) table[original] = translated;
  }
  const lost = translations.filter((text, index) => text && !found.has(index)).length;
  if (lost > 0) {
    throw new Error(
      `monaco-editor 的文案写法变了：有 ${lost} 条译文找不到对应的原文，中文界面要重新适配`,
    );
  }
  return table;
}

/** 改写 nls.js 里取文案的两处 */
export function translateNls(source: string, table: MessageTable): string {
  const edits: [string, string][] = [
    ["return _format(message, args);\n}", "return _format(__chinese(message), args);\n}"],
    ["message = originalMessage;", "message = __chinese(originalMessage);"],
  ];
  let code = source;
  for (const [from, to] of edits) {
    if (code.split(from).length !== 2) {
      throw new Error(
        `monaco-editor 的 nls.js 写法变了，找不到“${from.trim()}”，中文界面要重新适配`,
      );
    }
    code = code.replace(from, () => to);
  }
  return `${code}
const __messages = new Map(${JSON.stringify(Object.entries(table))});
function __chinese(text) {
  return __messages.get(text) ?? text;
}
`;
}

const NLS_FILE = /[\\/]monaco-editor[\\/]esm[\\/]vs[\\/]nls\.js$/;

let cached: MessageTable | null = null;
function packagedTable(): MessageTable {
  if (!cached) {
    const root = path.dirname(createRequire(import.meta.url).resolve("monaco-editor/package.json"));
    const read = (file: string): string => fs.readFileSync(path.join(root, file), "utf8");
    cached = buildMessageTable(
      read("dev/vs/editor/editor.main.js"),
      read("dev/vs/nls.messages.zh-cn.js"),
    );
  }
  return cached;
}

/** 正式打包用 */
export function monacoChinese(): {
  name: string;
  enforce: "pre";
  transform: (code: string, id: string) => { code: string; map: null } | null;
} {
  return {
    name: "monaco-chinese",
    enforce: "pre",
    transform(code, id) {
      if (!NLS_FILE.test(id.split("?")[0])) return null;
      return { code: translateNls(code, packagedTable()), map: null };
    },
  };
}

interface EsbuildBuild {
  onLoad: (
    options: { filter: RegExp },
    callback: (args: { path: string }) => { contents: string; loader: "js" },
  ) => void;
}

/** 开发模式用：那时 Monaco 由 esbuild 预先打包，不经过上面的插件 */
export function monacoChineseEsbuild(): { name: string; setup: (build: EsbuildBuild) => void } {
  return {
    name: "monaco-chinese",
    setup(build) {
      build.onLoad({ filter: NLS_FILE }, (args) => ({
        contents: translateNls(fs.readFileSync(args.path, "utf8"), packagedTable()),
        loader: "js",
      }));
    },
  };
}
