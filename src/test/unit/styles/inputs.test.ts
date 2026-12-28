/**
 * 文本输入的默认外观只能来自 controls.css 里一条零优先级的规则（:where(...)），
 * 这样组件用自己的一个类就能改掉边框和底色，不需要 !important。
 * 凡是“用元素选择器命中所有文本输入”、而且优先级高于一个类（带属性 / 伪类，或用了 !important）的规则，
 * 都会把框重新套回去——终端输入行和命令面板的输入行就是这样被套上紫色圆角框的。
 */
import { describe, expect, it } from "vitest";
import { norm, readText, reachableCss, topLevelBlocks } from "./css-helpers";

const TEXT_INPUT =
  /^(input(\[type=["']?(text|search|number)["']?\])?|textarea|select)(:{1,2}[\w-]+(\([^)]*\))?)*$/;

/** 按顶层逗号拆分选择器列表；:where(a, b) 这类括号里的逗号不拆 */
function splitSelectors(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else current += ch;
  }
  parts.push(current.trim());
  return parts;
}

describe("文本输入的全局规则", () => {
  it("没有用元素选择器强制文本输入外观的规则", () => {
    const offenders: string[] = [];
    for (const file of reachableCss()) {
      for (const block of topLevelBlocks(readText(file))) {
        for (const selector of splitSelectors(block.selector)) {
          if (!TEXT_INPUT.test(selector)) continue;
          const aboveOneClass = /[[:]/.test(selector.replace(/::[\w-]+$/, ""));
          if (aboveOneClass || block.body.includes("!important")) {
            offenders.push(`${file}: ${selector}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("默认外观在 controls.css 里，零优先级，只用设计变量", () => {
    const blocks = topLevelBlocks(readText("src/renderer/styles/controls.css"));
    const base = blocks.find(
      (b) =>
        norm(b.selector) ===
        norm(
          ':where(input[type="text"], input[type="password"], input[type="search"], input[type="number"], select, textarea)',
        ),
    );
    expect(base).toBeDefined();
    const body = norm(base?.body);
    expect(body).toContain("background:var(--mc-bg-input)");
    expect(body).toContain("border:1pxsolidvar(--mc-border-default)");
    expect(body).toContain("border-radius:var(--mc-radius-md)");
    expect(body).not.toContain("!important");

    // 焦点规则同样是零优先级：伪类写在 :where() 里面
    const focus = blocks.find(
      (b) =>
        norm(b.selector) ===
        norm(
          ':where(input[type="text"]:focus-visible, input[type="password"]:focus-visible, input[type="search"]:focus-visible, input[type="number"]:focus-visible, select:focus-visible, textarea:focus-visible)',
        ),
    );
    expect(norm(focus?.body)).toContain("border-color:var(--mc-border-focus)");
    expect(blocks.some((b) => /:where\([^)]*\):focus/.test(b.selector))).toBe(false);
  });
});
