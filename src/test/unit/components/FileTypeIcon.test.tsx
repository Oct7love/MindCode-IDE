/** 文件图标：不同类型用不同的图形，不只靠颜色区分 */
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { FileTypeIcon, fileKind } from "../../../renderer/components/FileTypeIcon";
import { rootVars, readText } from "../styles/css-helpers";

afterEach(cleanup);

describe("fileKind", () => {
  it.each([
    ["tasks.ts", "code"],
    ["App.TSX", "code"],
    ["main.py", "code"],
    ["tasks.test.ts", "test"],
    ["Board.spec.tsx", "test"],
    ["server_test.go", "test"],
    ["index.html", "markup"],
    ["board.css", "style"],
    ["theme.scss", "style"],
    ["package.json", "config"],
    ["pnpm-lock.yaml", "config"],
    [".gitignore", "config"],
    ["Dockerfile", "config"],
    ["README.md", "doc"],
    ["logo.svg", "image"],
    ["photo.webp", "image"],
    ["LICENSE", "other"],
    ["data.bin", "other"],
    ["contest.ts", "code"],
  ])("%s → %s", (name, kind) => {
    expect(fileKind(name)).toBe(kind);
  });
});

describe("FileTypeIcon", () => {
  const shape = (name: string): string =>
    render(<FileTypeIcon name={name} />).container.querySelector("svg")?.innerHTML ?? "";

  it("八类文件的图形各不相同，都是线性图标", () => {
    const names = ["a.ts", "a.test.ts", "a.html", "a.css", "a.json", "a.md", "a.png", "a.unknown"];
    expect(new Set(names.map(shape)).size).toBe(names.length);
    cleanup();
    const { container } = render(<FileTypeIcon name="a.ts" />);
    expect(container.querySelector("svg")?.getAttribute("fill")).toBe("none");
  });

  it("颜色按扩展名；不要颜色时跟随文字", () => {
    const icon = (plain: boolean): HTMLElement =>
      render(<FileTypeIcon name="a.ts" plain={plain} />).container.firstElementChild as HTMLElement;
    expect(icon(false).style.getPropertyValue("--file-color")).toBeTruthy();
    expect(icon(true).getAttribute("style")).toBeNull();
  });

  it("浅色主题里把颜色压深：黄色、浅蓝的线条在白底上才看得见", () => {
    const css = readText("src/renderer/components/FileTypeIcon.css");
    expect(css).toMatch(/\[data-theme-type="light"\] \.file-type-icon/);
    expect(css).toContain("color-mix(");
    expect(rootVars(css)).toEqual({});
  });
});
