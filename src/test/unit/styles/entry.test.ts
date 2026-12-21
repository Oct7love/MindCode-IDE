/**
 * 入口页：不从网络加载字体；JS 加载前的首屏底色与加载后一致。
 */
import { describe, it, expect } from "vitest";
import { norm, readText, rootVars } from "./css-helpers";

const html = readText("src/renderer/index.html");

describe("index.html", () => {
  it("不从网络加载字体", () => {
    expect(html).not.toMatch(/<link[^>]+fonts\.(googleapis|gstatic)\.com/);
  });

  it("首屏底色等于 --mc-bg-app", () => {
    const tokens = rootVars(readText("src/renderer/styles/tokens.css"));
    const body = /body\s*\{([^}]*)\}/.exec(html);
    expect(body, "index.html 里应有 body 的内联样式").not.toBeNull();
    const background = /background\s*:\s*([^;]+);/.exec(body?.[1] ?? "");
    expect(norm(background?.[1])).toBe(norm(tokens["--mc-bg-app"]));
  });
});

describe("startupOptimizer", () => {
  it("不再往页面里插入网络字体", () => {
    expect(readText("src/renderer/services/startupOptimizer.ts")).not.toContain(
      "fonts.googleapis.com",
    );
  });
});
