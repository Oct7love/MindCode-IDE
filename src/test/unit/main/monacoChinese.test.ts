/**
 * Monaco 自己的界面文字（右键菜单、查找栏、补全提示……）换成包里自带的官方中文。
 * 用真实的包文件测：升级 Monaco 后格式变了，这里和构建都会立刻报错，而不是悄悄变回英文。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildMessageTable, monacoChinese, translateNls } from "../../../../vite/monacoChinese";

const pkg = path.dirname(require.resolve("monaco-editor/package.json"));
const read = (file: string): string => fs.readFileSync(path.join(pkg, file), "utf8");
const table = buildMessageTable(
  read("dev/vs/editor/editor.main.js"),
  read("dev/vs/nls.messages.zh-cn.js"),
);

describe("译文对照表", () => {
  it("常用的界面文字都有译文", () => {
    expect(table["Find"]).toBe("查找");
    expect(table["Copy"]).toBe("复制");
    expect(table["Command Palette"]).toBe("命令面板");
    expect(table["No results"]).toBe("无结果");
    // 压缩后的另一种写法：(0, nls.localize)(…)
    expect(table["Set Selection Anchor"]).toBe("设置选择定位点");
    expect(table["Go to Line/Column..."]).toBe("转到行/列...");
    // 和对象自带的属性同名的原文也要收进来
    expect(Object.entries(table)).toContainEqual(["constructor", "构造函数"]);
  });

  it("译文一条不漏都找到了原文；有找不到的就报错，不会悄悄留下一部分英文", () => {
    const chinese = (messages: string[]): string =>
      `define([], function () { globalThis._VSCODE_NLS_MESSAGES = ${JSON.stringify(messages)}; });`;
    const dev = 'nls.localize(0, "Find"); (0, nls_1.localize)(1, "Copy"); say(2, "Paste");';
    expect(buildMessageTable(dev, chinese(["查找", "复制"]))).toEqual({
      Find: "查找",
      Copy: "复制",
    });
    expect(() => buildMessageTable(dev, chinese(["查找", "复制", "粘贴"]))).toThrow(/1 条译文/);
  });

  it("占位符原样保留", () => {
    const broken = Object.entries(table).filter(([en, zh]) => {
      const marks = (text: string): string => (text.match(/\{\d+\}/g) ?? []).sort().join();
      return marks(en) !== marks(zh);
    });
    // 个别译文把同一个占位符用了两次或省掉，数量不该多
    expect(broken.length).toBeLessThan(10);
  });
});

describe("改写后的 nls.js", () => {
  /** 去掉 import / export，在函数里直接执行 */
  const load = (
    source: string,
  ): {
    localize: (key: string, message: string, ...args: unknown[]) => string;
    localize2: (key: string, message: string) => { value: string; original: string };
  } =>
    new Function(
      "getNLSLanguage",
      "getNLSMessages",
      `${source.replace(/^import .*$|^export \{.*$/gm, "").replace(/^export /gm, "")}
       return { localize, localize2 };`,
    )(
      () => undefined,
      () => undefined,
    );
  const nls = load(translateNls(read("esm/vs/nls.js"), table));

  it("有译文的显示中文，没有的显示原文，参数照常填入", () => {
    expect(nls.localize("k", "Find")).toBe("查找");
    expect(nls.localize("k", "Something Monaco never says {0}", 3)).toBe(
      "Something Monaco never says 3",
    );
    expect(nls.localize2("k", "Command Palette")).toEqual({
      value: "命令面板",
      original: "Command Palette",
    });
  });

  it("认不出 nls.js 的写法时直接报错", () => {
    expect(() => translateNls("export function localize() {}", table)).toThrow(/monaco/i);
  });
});

describe("Vite 插件", () => {
  it("只改写 Monaco 的 nls.js", () => {
    const plugin = monacoChinese();
    const run = plugin.transform as (code: string, id: string) => { code: string } | null;
    const source = read("esm/vs/nls.js");
    expect(run(source, "/x/node_modules/monaco-editor/esm/vs/nls.js?v=1")?.code).toContain("查找");
    expect(run(source, "C:\\x\\monaco-editor\\esm\\vs\\nls.js")?.code).toContain("查找");
    expect(run(source, "/x/node_modules/monaco-editor/esm/vs/nls.messages.js")).toBeNull();
    expect(run(source, "/x/src/nls.js")).toBeNull();
  });
});
