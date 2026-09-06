/**
 * agentToolService 的工具实参读取助手。
 *
 * 这些助手取代的是模型 JSON 实参上的裸属性访问（`args.line`、`args.maxResults || 50` 等），
 * 原表达式依赖 JavaScript 的隐式转换：`"5" - 1 === 4`、`Math.min("5", 30) === 5`、
 * `arr.slice(0, "10")`。所以助手必须保留同一套转换语义，否则模型发出字符串数字时会
 * 静默回落到默认值。本文件把这套语义钉死。
 */
import { describe, it, expect } from "vitest";
import { argString, argNumber, argBoolean } from "@services/agentToolService";

describe("argString", () => {
  it("原样返回字符串", () => {
    expect(argString({ path: "src/a.ts" }, "path")).toBe("src/a.ts");
    expect(argString({ path: "" }, "path")).toBe("");
  });

  it("非字符串与缺失回落到 fallback（默认空串）", () => {
    expect(argString({ path: 123 }, "path")).toBe("");
    expect(argString({ path: null }, "path")).toBe("");
    expect(argString({}, "path")).toBe("");
    expect(argString({}, "path", "fallback")).toBe("fallback");
  });
});

describe("argNumber", () => {
  it("原样返回有限数字", () => {
    expect(argNumber({ line: 5 }, "line", 1)).toBe(5);
    expect(argNumber({ line: -3 }, "line", 1)).toBe(-3);
    expect(argNumber({ line: 5.5 }, "line", 1)).toBe(5.5);
  });

  // 回归：原表达式 `(args.line || 1) - 1` 对字符串数字做隐式转换，
  // 助手若只认 typeof === "number"，模型发 {"line":"5"} 会静默变成默认值。
  it("按 JS 算术语义转换字符串数字", () => {
    expect(argNumber({ line: "5" }, "line", 1)).toBe(5);
    expect(argNumber({ line: "5.5" }, "line", 1)).toBe(5.5);
    expect(argNumber({ line: " 7 " }, "line", 1)).toBe(7);
    expect(argNumber({ line: "-2" }, "line", 1)).toBe(-2);
  });

  it("空串 / 不可转换 / 缺失 / 非有限值回落到 fallback", () => {
    expect(argNumber({ line: "" }, "line", 1)).toBe(1);
    expect(argNumber({ line: "abc" }, "line", 1)).toBe(1);
    expect(argNumber({}, "line", 1)).toBe(1);
    expect(argNumber({ line: undefined }, "line", 1)).toBe(1);
    expect(argNumber({ line: null }, "line", 1)).toBe(1);
    expect(argNumber({ line: NaN }, "line", 1)).toBe(1);
    expect(argNumber({ line: Infinity }, "line", 1)).toBe(1);
  });

  // 原表达式一律写作 `args.x || fallback`，`||` 作用在**原值**上：
  // 数字 0 是假值 → 回落；字符串 "0" 是真值 → 保留为 0。
  it('按原值真假决定回落：数字 0 回落，字符串 "0" 保留', () => {
    expect(argNumber({ topK: 0 }, "topK", 5)).toBe(5);
    expect(argNumber({ topK: "0" }, "topK", 5)).toBe(0);
  });

  it("其余真值按 JS 算术语义转换（与原表达式一致）", () => {
    // 原：`true - 1 === 0`，即 true 当 1 用
    expect(argNumber({ line: true }, "line", 9)).toBe(1);
    // 原：`[] - 1 === -1`，即 [] 当 0 用
    expect(argNumber({ line: [] }, "line", 9)).toBe(0);
    // 原：`false || 9` → 9
    expect(argNumber({ line: false }, "line", 9)).toBe(9);
  });
});

describe("argBoolean", () => {
  it("原样返回布尔值", () => {
    expect(argBoolean({ staged: true }, "staged")).toBe(true);
    expect(argBoolean({ staged: false }, "staged")).toBe(false);
  });

  it("缺失回落到 fallback", () => {
    expect(argBoolean({}, "staged")).toBe(false);
    expect(argBoolean({ staged: undefined }, "staged")).toBe(false);
    expect(argBoolean({}, "staged", true)).toBe(true);
  });

  // 唯一调用点是 git:diff 的 staged，值经 preload 的 `staged || false`
  // 到达主进程后只做 `staged ? ["diff","--cached"] : ["diff"]` 的真假判断，
  // 所以原代码对非布尔值就是取真假。含 "false" 这种字符串也判真——保留该语义。
  it("非布尔值按真假转换（与原 git:diff 的真假判断一致）", () => {
    expect(argBoolean({ staged: "true" }, "staged")).toBe(true);
    expect(argBoolean({ staged: "false" }, "staged")).toBe(true);
    expect(argBoolean({ staged: 1 }, "staged")).toBe(true);
    expect(argBoolean({ staged: 0 }, "staged")).toBe(false);
    expect(argBoolean({ staged: null }, "staged")).toBe(false);
    expect(argBoolean({ staged: "" }, "staged")).toBe(false);
  });
});
