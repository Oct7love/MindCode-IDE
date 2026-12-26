/** 差异视图：收起没改的部分，点开能看；统一与分栏两种排法 */
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DiffStat, DiffView } from "../../../renderer/components/diff/DiffView";

afterEach(cleanup);

const before = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
const after = before.map((l, i) => (i === 19 ? "changed" : l));
const texts = (root: ParentNode, selector: string): string[] =>
  [...root.querySelectorAll(selector)].map((el) => el.textContent ?? "");

describe("DiffView", () => {
  it("改动直接可见，没改的部分写明隐藏了几行，点一下展开", () => {
    const { container } = render(<DiffView before={before.join("\n")} after={after.join("\n")} />);
    expect(screen.getByText("changed")).toBeTruthy();
    expect(screen.queryByText("line 1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "已隐藏 16 行未改动代码" }));
    expect(screen.getByText("line 1")).toBeTruthy();
    expect(texts(container, ".diff-fold")).toEqual(["已隐藏 17 行未改动代码"]);
  });

  it("行号只有一列：删除行用旧行号，其余用新行号", () => {
    const { container } = render(<DiffView before={"a\nb\nc"} after={"a\nx\ny\nc"} />);
    const rows = [...container.querySelectorAll(".diff-row")].map((row) => [
      row.querySelector(".diff-num")?.textContent,
      row.querySelector(".diff-sign")?.textContent,
      row.querySelector(".diff-text")?.textContent,
    ]);
    expect(rows).toEqual([
      ["1", " ", "a"],
      ["2", "-", "b"],
      ["2", "+", "x"],
      ["3", "+", "y"],
      ["4", " ", "c"],
    ]);
  });

  it("只给了文件里的一段时，行号从那一段在文件里的位置开始数", () => {
    const { container, rerender } = render(
      <DiffView before={"a\nb"} after={"a\nx"} firstLine={98} />,
    );
    expect(texts(container, ".diff-num")).toEqual(["98", "99", "99"]);
    rerender(<DiffView view="split" before={"a\nb"} after={"a\nx"} firstLine={99} />);
    expect(texts(container, ".diff-num")).toEqual(["99", "100", "99", "100"]);
    const root = container.querySelector<HTMLElement>(".diff-view")!;
    expect(root.style.getPropertyValue("--diff-digits")).toBe("3");
  });

  it("行号列的宽度按两侧最大的行号算，末尾是短的一侧时也够宽", () => {
    const long = Array.from({ length: 120 }, (_, i) => `old ${i}`).join("\n");
    const { container } = render(<DiffView before={long} after="new" />);
    const root = container.querySelector<HTMLElement>(".diff-view")!;
    expect(root.style.getPropertyValue("--diff-digits")).toBe("3");
  });

  it("分栏时左右行数相同，缺的一侧补空行", () => {
    const { container } = render(<DiffView view="split" before={"a\nb"} after={"a\nx\ny"} />);
    const [left, right] = [...container.querySelectorAll(".diff-side")];
    expect(texts(left, ".diff-text")).toEqual(["a", "b", ""]);
    expect(texts(right, ".diff-text")).toEqual(["a", "x", "y"]);
  });

  it("分栏时点任意一侧的折叠行，两侧一起展开", () => {
    const { container } = render(
      <DiffView view="split" before={before.join("\n")} after={after.join("\n")} />,
    );
    fireEvent.click(container.querySelectorAll(".diff-side")[1].querySelector(".diff-fold")!);
    const [left, right] = [...container.querySelectorAll(".diff-side")];
    expect(left.children.length).toBe(right.children.length);
    expect(texts(left, ".diff-text")).toContain("line 1");
  });

  it("内容相同时说明没有差异，而不是留一块空白", () => {
    render(<DiffView before={"a\nb\n"} after={"a\r\nb\r\n"} />);
    expect(screen.getByText("没有差异")).toBeTruthy();
  });

  it("新增几千行时先画一部分，其余点了再画", () => {
    const { container } = render(
      <DiffView before="" after={Array.from({ length: 3000 }, (_, i) => `n${i}`).join("\n")} />,
    );
    expect(container.querySelectorAll(".diff-row")).toHaveLength(1000);
    fireEvent.click(screen.getByRole("button", { name: "显示其余 2000 行" }));
    expect(container.querySelectorAll(".diff-row")).toHaveLength(3000);
  });

  it("换了内容之后，之前点开的折叠不会套用到新内容上", () => {
    const { rerender } = render(<DiffView before={before.join("\n")} after={after.join("\n")} />);
    fireEvent.click(screen.getByRole("button", { name: "已隐藏 16 行未改动代码" }));
    const other = before.map((l, i) => (i === 29 ? "another" : l));
    rerender(<DiffView before={before.join("\n")} after={other.join("\n")} />);
    expect(screen.getByRole("button", { name: "已隐藏 26 行未改动代码" })).toBeTruthy();
  });
});

describe("DiffStat", () => {
  it("显示增删行数，为 0 的一侧不显示", () => {
    const { container, rerender } = render(<DiffStat added={5} removed={2} />);
    expect(container.textContent).toBe("+5-2");
    rerender(<DiffStat added={5} removed={0} />);
    expect(container.textContent).toBe("+5");
  });
});
