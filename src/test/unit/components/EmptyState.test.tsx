import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EmptyState } from "../../../renderer/components/AIPanel/EmptyState";
import type { AIMode } from "../../../renderer/stores";
import { iconGlyphs } from "../styles/css-helpers";

const EXPECTED: [AIMode, string, number][] = [
  ["chat", "想了解这个项目的什么？", 3],
  ["agent", "交给 Agent 做什么？", 3],
  ["plan", "要规划哪件事？", 2],
  ["debug", "哪里出了问题？", 2],
];

describe("EmptyState", () => {
  afterEach(cleanup);

  for (const [mode, lead, count] of EXPECTED) {
    it(`${mode} 模式：一句引导加 ${count} 条建议`, () => {
      render(<EmptyState mode={mode} hasWorkspace onPick={vi.fn()} />);
      expect(screen.getByText(lead)).toBeTruthy();
      const suggestions = screen.getAllByRole("button");
      expect(suggestions).toHaveLength(count);
      for (const s of suggestions) {
        expect(s.classList.contains("ai-empty-suggestion")).toBe(true);
        expect(s.querySelector("svg")).toBeTruthy();
      }
    });
  }

  it("没有打开文件夹时不提“这个项目”“当前文件”，也不建议做不到的事", () => {
    const leads: string[] = [];
    for (const mode of ["chat", "agent", "plan", "debug"] as const) {
      const { container } = render(
        <EmptyState mode={mode} hasWorkspace={false} onPick={vi.fn()} />,
      );
      expect(container.textContent, mode).not.toMatch(/这个项目|当前文件|哪些文件/);
      leads.push(container.querySelector(".ai-empty-lead")?.textContent ?? "");
      cleanup();
    }
    expect(leads).toEqual([
      "想问点什么？",
      "先打开一个文件夹，Agent 才能读写代码",
      "要规划哪件事？",
      "哪里出了问题？",
    ]);
  });

  it("点击建议，把它的文字交给 onPick（由外层填进输入框）", () => {
    const onPick = vi.fn();
    render(<EmptyState mode="chat" hasWorkspace onPick={onPick} />);
    const first = screen.getAllByRole("button")[0];
    fireEvent.click(first);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(first.textContent);
    expect(first.textContent).toBe("解释当前文件在做什么");
  });

  it("没有模型自我介绍、卡片网格、快捷键说明和图标字形", () => {
    const { container } = render(<EmptyState mode="chat" hasWorkspace onPick={vi.fn()} />);
    const text = container.textContent ?? "";
    expect(text).not.toContain("Hi, I'm");
    expect(text).not.toContain("Enter");
    expect(container.querySelector(".empty-state-action-card")).toBeNull();
    expect(container.querySelector(".empty-state-logo-ring")).toBeNull();
    expect(iconGlyphs(text)).toEqual([]);
  });

  it("有一个 28px 的品牌标记", () => {
    const { container } = render(<EmptyState mode="agent" hasWorkspace onPick={vi.fn()} />);
    const logo = container.querySelector(".ai-empty-mark svg");
    expect(logo?.getAttribute("width")).toBe("28");
  });
});
