/** 行内 AI 编辑：描述 → 生成 → 看差异 → 接受或拒绝。全程可以只用键盘 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { InlineEditWidget } from "../../../renderer/components/InlineEditWidget";
import { iconGlyphs } from "../styles/css-helpers";

type Props = React.ComponentProps<typeof InlineEditWidget>;
type Callbacks = Parameters<Props["onAsk"]>[1];

let asked: { prompt: string; cb: Callbacks; cancel: ReturnType<typeof vi.fn> }[] = [];
const onApply = vi.fn();
const onClose = vi.fn();

const open = (extra: Partial<Props> = {}): ReturnType<typeof render> =>
  render(
    <InlineEditWidget
      position={{ top: 40, left: 60 }}
      selectedCode={"const a = 1;"}
      firstLine={36}
      language="typescript"
      platform="mac"
      onApply={onApply}
      onClose={onClose}
      onAsk={(prompt, cb) => {
        const cancel = vi.fn();
        asked.push({ prompt, cb, cancel });
        return cancel;
      }}
      {...extra}
    />,
  );
const field = (): HTMLTextAreaElement => screen.getByLabelText("要怎么改");
const generate = (text = "改成 2"): void => {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.keyDown(field(), { key: "Enter" });
};
const finish = (result: string): void => act(() => asked[asked.length - 1].cb.onComplete(result));

beforeEach(() => {
  asked = [];
  onApply.mockReset();
  onClose.mockReset();
});
afterEach(cleanup);

describe("输入", () => {
  it("打开就能输入；没有标题栏，键位提示按平台写", () => {
    const { container } = open();
    expect(document.activeElement).toBe(field());
    expect(container.textContent).not.toContain("AI 编辑");
    expect(container.querySelector("kbd")).toBeNull();
    const hints = container.querySelector(".inline-edit-hints")?.textContent;
    cleanup();
    const other = open({ platform: "win" }).container;
    expect(other.querySelector(".inline-edit-hints")?.textContent).not.toBe(hints);
    expect(other.querySelector(".inline-edit-hints")?.textContent).toContain("Shift+Enter 换行");
    expect(iconGlyphs(other.textContent ?? "")).toEqual([]);
  });

  it("输入法选字时的 Esc 是取消拼音，不关闭", () => {
    open();
    fireEvent.change(field(), { target: { value: "改成" } });
    fireEvent.keyDown(field(), { key: "Escape", isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("回车生成，把选中的代码和要求一起交出去；空的、输入法选字的、带 Shift 的不算", () => {
    open();
    fireEvent.keyDown(field(), { key: "Enter" });
    fireEvent.change(field(), { target: { value: "改成 2" } });
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(field(), { key: "Enter", shiftKey: true });
    expect(asked).toHaveLength(0);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(asked).toHaveLength(1);
    expect(asked[0].prompt).toContain("const a = 1;");
    expect(asked[0].prompt).toContain("改成 2");
  });
});

describe("生成与结果", () => {
  it("生成中显示已经写出的部分；完成后显示差异、增删行数和两个按钮", () => {
    const { container } = open();
    generate();
    act(() => asked[0].cb.onToken("const a"));
    expect(container.querySelector(".inline-edit-stream")?.textContent).toBe("const a");
    finish("```ts\nconst a = 2;\n```");
    expect(container.querySelector(".inline-edit-stream")).toBeNull();
    expect([...container.querySelectorAll(".diff-text")].map((el) => el.textContent)).toEqual([
      "const a = 1;",
      "const a = 2;",
    ]);
    expect(container.querySelector(".diff-stat")?.textContent).toBe("+1-1");
    fireEvent.click(screen.getByRole("button", { name: /接受/ }));
    expect(onApply).toHaveBeenCalledWith("const a = 2;");
  });

  it("保留代码原来的缩进：只去掉模型加的代码块标记", () => {
    open({ selectedCode: "    a();" });
    generate();
    finish("```ts\n    b();\n```");
    fireEvent.click(screen.getByRole("button", { name: /接受/ }));
    expect(onApply).toHaveBeenCalledWith("    b();");
  });

  it.each([
    ["整行选中（末尾带换行）", "const a = 1;\n", "const b = 2;", "const b = 2;\n"],
    ["末尾连着空行", "const a = 1;\n\n", "const b = 2;\n", "const b = 2;\n\n"],
    ["Windows 换行", "const a = 1;\r\n", "const b = 2;", "const b = 2;\r\n"],
    ["没选到行尾", "const a = 1;", "const b = 2;\n", "const b = 2;"],
    ["整行删掉时不留空行", "const a = 1;\n", "", ""],
  ])("写回的内容和选中的那段一样收尾，不会把下一行接上来：%s", (_name, selected, result, text) => {
    open({ selectedCode: selected });
    generate();
    finish(result);
    fireEvent.click(screen.getByRole("button", { name: /接受/ }));
    expect(onApply).toHaveBeenCalledWith(text);
  });

  it("等结果时已经去别处打字：结果出来不抢焦点，接着打的空格不会变成接受", () => {
    open();
    generate();
    const elsewhere = document.createElement("textarea");
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    finish("const a = 2;");
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it("结果出来后焦点在“接受”上：Tab 或回车接受，Esc 拒绝", () => {
    open();
    generate();
    finish("const a = 2;");
    const accept = screen.getByRole("button", { name: /接受/ });
    expect(document.activeElement).toBe(accept);
    fireEvent.keyDown(accept, { key: "Tab" });
    expect(onApply).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(accept, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("差异里的行号是文件里的行号，不是从 1 重新数", () => {
    const { container } = open();
    generate();
    finish("const a = 2;");
    const numbers = [...container.querySelectorAll(".diff-num")].map((el) => el.textContent);
    expect(numbers).toEqual(["36", "36"]);
  });

  it("只在自己里面认 Tab：焦点在别处时按 Tab 不会接受修改", () => {
    open();
    generate();
    finish("const a = 2;");
    const elsewhere = document.createElement("input");
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    fireEvent.keyDown(elsewhere, { key: "Tab" });
    expect(onApply).not.toHaveBeenCalled();
    elsewhere.remove();
  });

  it("模型原样返回时说明没有改动，不能接受", () => {
    open();
    generate();
    finish("const a = 1;");
    expect(screen.getByText("没有差异")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /接受/ })).toBeNull();
  });
});

describe("出错与取消", () => {
  it("出错时显示原因和来源，重试会用同样的要求重新生成", () => {
    const { container } = open();
    generate();
    act(() => asked[0].cb.onError("【Anthropic 官方 · claude-sonnet-5-5】请求太频繁"));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("请求太频繁");
    expect(alert.textContent).toContain("Claude Sonnet 5.5");
    expect(container.textContent).not.toContain("【");
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(asked).toHaveLength(2);
    expect(asked[1].prompt).toBe(asked[0].prompt);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("生成中按 Esc 关闭，请求随之取消；迟到的结果不起作用", () => {
    const { unmount } = open();
    generate();
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(asked[0].cancel).toHaveBeenCalledTimes(1);
    expect(() => asked[0].cb.onComplete("迟到")).not.toThrow();
  });
});
