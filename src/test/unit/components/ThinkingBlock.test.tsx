import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThinkingBlock } from "../../../renderer/components/AIPanel/ThinkingBlock";
import { ThinkingUI } from "../../../renderer/components/AIPanel/ThinkingUI";
import { iconGlyphs } from "../styles/css-helpers";

describe("ThinkingBlock", () => {
  afterEach(cleanup);

  it("思考中：标题“思考中”，内容展开", () => {
    const { container } = render(<ThinkingBlock content="先看一下文件结构" isThinking />);
    const header = screen.getByRole("button", { name: /思考中/ });
    expect(header.tagName).toBe("BUTTON");
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("先看一下文件结构");
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("思考完成：标题“思考过程”，默认收起，点击展开 / 收起", () => {
    const { container } = render(
      <ThinkingBlock content="先看一下文件结构" isThinking={false} autoCollapseDelay={0} />,
    );
    const header = screen.getByRole("button", { name: /思考过程/ });
    expect(header.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(header);
    expect(header.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(header);
    expect(header.getAttribute("aria-expanded")).toBe("false");
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/expand|collapse|Thinking|Analysis/);
    expect(iconGlyphs(text)).toEqual([]);
  });

  it("没有内容也不在思考时不渲染", () => {
    const { container } = render(<ThinkingBlock content="" isThinking={false} />);
    expect(container.firstChild).toBeNull();
  });
});

describe("ThinkingUI", () => {
  afterEach(cleanup);

  it("轨迹与思路用图标和中文，状态标记不用字形", () => {
    const { container } = render(
      <ThinkingUI
        data={{
          ui: { title: "分析中", mode: "done", model: "m", language: "zh", time_ms: 1200 },
          thought_summary: ["先读文件", "再定位问题"],
          trace: [
            { stage: "read", label: "读取 index.ts", status: "ok" },
            { stage: "search", label: "搜索引用", status: "warn" },
            { stage: "edit", label: "修改函数", status: "fail" },
            { stage: "test", label: "运行测试", status: "running" },
          ],
          final_answer: "",
        }}
      />,
    );
    const text = container.textContent ?? "";
    expect(text).toContain("思路");
    expect(text).toContain("2 步");
    expect(text).not.toMatch(/Thought|steps/);
    expect(container.querySelectorAll(".trace-event svg").length).toBeGreaterThanOrEqual(4);
    expect(iconGlyphs(text)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /思路/ }));
    expect(container.textContent).toContain("先读文件");
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });
});
