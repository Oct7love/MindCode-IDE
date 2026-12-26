import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ModeSelector } from "../../../renderer/components/AIPanel/ModeSelector";
import { iconGlyphs } from "../styles/css-helpers";

describe("ModeSelector", () => {
  afterEach(cleanup);

  it("触发器显示当前模式，带图标", () => {
    const { container } = render(<ModeSelector mode="plan" onChange={vi.fn()} />);
    const trigger = container.querySelector(".ai-mode-trigger") as HTMLElement;
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger.querySelector(".ai-mode-trigger-label")?.textContent).toBe("Plan");
    expect(trigger.querySelector("svg")).toBeTruthy();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("打开后列出四种模式，当前项被勾选", () => {
    const { container } = render(<ModeSelector mode="chat" onChange={vi.fn()} />);
    fireEvent.click(container.querySelector(".ai-mode-trigger") as HTMLElement);
    const options = [...container.querySelectorAll(".ai-mode-option")];
    expect(options.map((o) => o.querySelector(".ai-mode-option-label")?.textContent)).toEqual([
      "Agent",
      "Plan",
      "Debug",
      "Ask",
    ]);
    expect(options.map((o) => o.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "false",
      "true",
    ]);
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("选择一项：回调并关闭", () => {
    const onChange = vi.fn();
    const { container } = render(<ModeSelector mode="chat" onChange={onChange} />);
    fireEvent.click(container.querySelector(".ai-mode-trigger") as HTMLElement);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Plan" }));
    expect(onChange).toHaveBeenCalledWith("plan");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("按 Esc 或点外面关闭", () => {
    const { container } = render(<ModeSelector mode="chat" onChange={vi.fn()} />);
    const trigger = container.querySelector(".ai-mode-trigger") as HTMLElement;
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(trigger);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("不显示不会触发的快捷键，也没有图标字形", () => {
    const { container } = render(<ModeSelector mode="agent" onChange={vi.fn()} />);
    fireEvent.click(container.querySelector(".ai-mode-trigger") as HTMLElement);
    const text = container.textContent ?? "";
    expect(text).not.toContain("Ctrl+I");
    expect(iconGlyphs(text)).toEqual([]);
  });

  it("禁用时点不开", () => {
    const { container } = render(<ModeSelector mode="agent" onChange={vi.fn()} disabled />);
    fireEvent.click(container.querySelector(".ai-mode-trigger") as HTMLElement);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
