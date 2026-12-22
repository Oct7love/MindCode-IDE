/** 磁盘上的文件被改了、而编辑器里还有没保存的改动时的提示条 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FileConflictBanner } from "../../../renderer/components/FileConflictBanner";

afterEach(cleanup);

describe("FileConflictBanner", () => {
  it("中文说明与三个操作；测试标识不变", () => {
    const onReload = vi.fn();
    const onKeep = vi.fn();
    const onCompare = vi.fn();
    const { container } = render(
      <FileConflictBanner onReload={onReload} onKeep={onKeep} onCompare={onCompare} />,
    );
    const banner = screen.getByTestId("file-conflict-banner");
    expect(banner.getAttribute("role")).toBe("alert");
    expect(banner.textContent).toContain("磁盘上的文件已被修改");
    for (const english of ["Reload", "Keep local", "Compare"]) {
      expect(container.textContent).not.toContain(english);
    }
    fireEvent.click(screen.getByTestId("file-conflict-reload"));
    fireEvent.click(screen.getByTestId("file-conflict-keep"));
    fireEvent.click(screen.getByTestId("file-conflict-compare"));
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onKeep).toHaveBeenCalledTimes(1);
    expect(onCompare).toHaveBeenCalledTimes(1);
  });

  it("“改用磁盘版本”会丢掉没保存的改动：提示里写明；三个都是次级按钮", () => {
    render(<FileConflictBanner onReload={vi.fn()} onKeep={vi.fn()} onCompare={vi.fn()} />);
    const reload = screen.getByRole("button", { name: "改用磁盘版本" });
    expect(reload.title).toContain("放弃");
    for (const name of ["改用磁盘版本", "保留我的改动", "对比"]) {
      const button = screen.getByRole("button", { name });
      expect(button.classList.contains("mc-button"), name).toBe(true);
      expect(button.classList.contains("mc-button--primary"), name).toBe(false);
    }
  });
});
