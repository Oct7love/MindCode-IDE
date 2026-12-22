import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MessageContextMenu } from "../../../renderer/components/AIPanel/MessageContextMenu";
import { CopyMenu } from "../../../renderer/components/AIPanel/CopyMenu";
import { CopyFeedback } from "../../../renderer/components/AIPanel/CopyFeedback";
import { CopyButton } from "../../../renderer/components/AIPanel/CopyButton";
import { iconGlyphs } from "../styles/css-helpers";

const WITH_CODE = "说明\n\n```ts\nconst a = 1;\n```\n";

describe("消息的右键菜单", () => {
  afterEach(cleanup);

  it("菜单项是中文，快捷键按平台书写", () => {
    render(
      <MessageContextMenu
        isOpen
        position={{ x: 10, y: 10 }}
        content={WITH_CODE}
        onClose={vi.fn()}
      />,
    );
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent ?? "");
    expect(items[0]).toContain("复制");
    expect(items[0]).toContain("Ctrl+C");
    expect(items[1]).toContain("复制为纯文本");
    expect(items[1]).toContain("Ctrl+Shift+C");
    expect(items[2]).toContain("复制为 Markdown");
    expect(items[3]).toContain("复制全部代码块（1）");
    expect(items.join(" ")).not.toMatch(/Copy|Plain Text|Code Blocks/);
    expect(iconGlyphs(items.join(" "))).toEqual([]);
  });
});

describe("复制菜单", () => {
  afterEach(cleanup);

  it("展开后的选项是中文；没有代码块时“复制代码块”不可用", () => {
    render(<CopyMenu content="只有文字" />);
    fireEvent.click(screen.getByTitle("更多复制方式"));
    // 下拉层渲染在 body 上（portal）
    const text = document.body.textContent ?? "";
    expect(text).toContain("复制为纯文本");
    expect(text).toContain("复制为 Markdown");
    expect(text).toContain("复制代码块（0）");
    expect(text).not.toMatch(/Copy|Plain Text|Code Blocks/);
  });
});

describe("复制成功的提示", () => {
  afterEach(cleanup);

  it("用图标不用字形", () => {
    const { container } = render(<CopyFeedback show message="已复制到剪贴板" />);
    expect(container.textContent).toBe("已复制到剪贴板");
    expect(container.querySelector(".copy-feedback svg")).toBeTruthy();
  });
});

describe("复制按钮", () => {
  afterEach(cleanup);

  it("文字和提示是中文", () => {
    render(<CopyButton content="x" />);
    const button = screen.getByRole("button", { name: "复制到剪贴板" });
    expect(button.textContent).toBe("复制");
    expect(button.title).toBe("复制到剪贴板");
  });
});
