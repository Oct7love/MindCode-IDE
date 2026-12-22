import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ActivityBar } from "../../../renderer/components/ActivityBar";

const IDS = [
  "activity-explorer",
  "activity-search",
  "activity-git",
  "activity-debug",
  "activity-extensions",
  "activity-settings",
];

describe("ActivityBar", () => {
  afterEach(cleanup);

  it("五个导航按钮加设置，没有账户按钮", () => {
    render(<ActivityBar tab="files" onTabChange={vi.fn()} />);
    for (const id of IDS) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(6);
    expect(screen.queryByTitle(/账户|Account/i)).toBeNull();
    expect(screen.queryByLabelText(/账户|Account/i)).toBeNull();
  });

  it("按钮有中文名称", () => {
    render(<ActivityBar tab="files" onTabChange={vi.fn()} />);
    const names = IDS.map((id) => screen.getByTestId(id).getAttribute("aria-label"));
    expect(names).toEqual(["资源管理器", "搜索", "源代码管理", "运行和调试", "扩展", "设置"]);
  });

  it("只有当前项带 aria-current 与 active 类", () => {
    render(<ActivityBar tab="git" onTabChange={vi.fn()} />);
    for (const id of IDS) {
      const button = screen.getByTestId(id);
      const isCurrent = id === "activity-git";
      expect(button.getAttribute("aria-current")).toBe(isCurrent ? "page" : null);
      expect(button.classList.contains("active")).toBe(isCurrent);
    }
  });

  it("点击按钮切换页签", () => {
    const onTabChange = vi.fn();
    render(<ActivityBar tab="files" onTabChange={onTabChange} />);
    fireEvent.click(screen.getByTestId("activity-search"));
    fireEvent.click(screen.getByTestId("activity-settings"));
    expect(onTabChange.mock.calls).toEqual([["search"], ["settings"]]);
  });

  it("有改动时源代码管理按钮显示角标，超过 99 显示 99+", () => {
    const { rerender } = render(<ActivityBar tab="files" onTabChange={vi.fn()} />);
    expect(screen.queryByTestId("activity-git-badge")).toBeNull();
    rerender(<ActivityBar tab="files" onTabChange={vi.fn()} gitChangeCount={0} />);
    expect(screen.queryByTestId("activity-git-badge")).toBeNull();
    rerender(<ActivityBar tab="files" onTabChange={vi.fn()} gitChangeCount={3} />);
    expect(screen.getByTestId("activity-git-badge").textContent).toBe("3");
    expect(screen.getByTestId("activity-git").getAttribute("aria-label")).toBe(
      "源代码管理，3 处改动",
    );
    rerender(<ActivityBar tab="files" onTabChange={vi.fn()} gitChangeCount={120} />);
    expect(screen.getByTestId("activity-git-badge").textContent).toBe("99+");
  });

  it("保留走查脚本依赖的结构类名", () => {
    const { container } = render(<ActivityBar tab="files" onTabChange={vi.fn()} />);
    expect(container.querySelector(".activitybar > .activitybar-top")).toBeTruthy();
    expect(container.querySelector(".activitybar > .activitybar-bottom")).toBeTruthy();
    expect(container.querySelectorAll(".activitybar-top > .activity-action")).toHaveLength(5);
    expect(container.querySelectorAll(".activitybar-bottom > .activity-action")).toHaveLength(1);
  });
});
