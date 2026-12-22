import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MarkdownRenderer } from "../../../renderer/components/MarkdownRenderer";
import { readText, stripComments } from "../styles/css-helpers";

const CONTENT = "看这个 `debounce` 函数：\n\n```ts\nexport const a = 1;\n```\n";

describe("MarkdownRenderer 的代码块", () => {
  afterEach(cleanup);

  it("头部有语言名和“复制”；没有应用回调时不出现“应用”", () => {
    const { container } = render(<MarkdownRenderer content={CONTENT} />);
    const block = container.querySelector(".code-block") as HTMLElement;
    expect(block.querySelector(".code-block-lang")?.textContent?.toLowerCase()).toBe("ts");
    expect(screen.getByRole("button", { name: "复制" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "应用" })).toBeNull();
    expect(block.textContent).not.toMatch(/Accept|Copy|Applied/);
  });

  it("有应用回调时出现“应用”，点击把代码和语言交出去，完成后显示“已应用”", async () => {
    const onApplyCode = vi.fn();
    const { container } = render(<MarkdownRenderer content={CONTENT} onApplyCode={onApplyCode} />);
    fireEvent.click(screen.getByRole("button", { name: "应用" }));
    expect(onApplyCode).toHaveBeenCalledWith("export const a = 1;", "ts");
    await waitFor(() =>
      expect(container.querySelector(".code-block")?.textContent).toContain("已应用"),
    );
    expect(container.textContent).not.toMatch(/Accept|Applied|✓/);
  });

  it("复制后按钮文字变成“已复制”", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<MarkdownRenderer content={CONTENT} />);
    fireEvent.click(screen.getByRole("button", { name: "复制" }));
    expect(writeText).toHaveBeenCalledWith("export const a = 1;");
    expect(await screen.findByRole("button", { name: "已复制" })).toBeTruthy();
  });

  it("行内代码是 .inline-code", () => {
    const { container } = render(<MarkdownRenderer content={CONTENT} />);
    expect(container.querySelector(".inline-code")?.textContent).toBe("debounce");
  });

  it("超过 15 行的代码块可以展开 / 收起，文案是中文", () => {
    const long =
      "```ts\n" + Array.from({ length: 30 }, (_, i) => `const v${i} = ${i};`).join("\n") + "\n```";
    render(<MarkdownRenderer content={long} />);
    const toggle = screen.getByRole("button", { name: /展开/ });
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: /收起/ })).toBeTruthy();
  });

  it("带可预览回调的代码区保留 .code-block-content.clickable", () => {
    const { container } = render(<MarkdownRenderer content={CONTENT} onPreviewCode={vi.fn()} />);
    expect(container.querySelector(".code-block-content.clickable")).toBeTruthy();
  });
});

describe("markdown.css", () => {
  it("不写颜色字面量，只用变量", () => {
    const css = stripComments(readText("src/renderer/styles/markdown.css"));
    expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? []).toEqual([]);
  });

  it("聊天里的代码块默认不显示行号", () => {
    const css = stripComments(readText("src/renderer/styles/markdown.css")).replace(/\s+/g, " ");
    expect(css).toMatch(/\.code-block \.line-number \{[^}]*display: none/);
  });
});
