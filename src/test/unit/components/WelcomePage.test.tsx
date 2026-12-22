import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  type RenderResult,
} from "@testing-library/react";
import { WelcomePage } from "../../../renderer/components/WelcomePage";
import { getRecentWorkspaces } from "../../../renderer/services/recentWorkspaces";
import type { Platform } from "../../../renderer/utils/platform";
import { iconGlyphs, readText } from "../styles/css-helpers";

vi.mock("../../../renderer/services/recentWorkspaces", () => ({
  getRecentWorkspaces: vi.fn(() => []),
  formatTimeAgo: () => "2 小时前",
}));

interface Options {
  hasWorkspace?: boolean;
  workspaceName?: string;
  platform?: Platform;
  version?: string;
}

function renderPage({
  hasWorkspace = false,
  workspaceName,
  platform = "mac",
  version,
}: Options = {}): RenderResult &
  Record<
    "onNewChat" | "onQuickOpen" | "onOpenTerminal" | "onOpenFolder" | "onOpenRecentFolder",
    ReturnType<typeof vi.fn>
  > {
  const handlers = {
    onNewChat: vi.fn(),
    onQuickOpen: vi.fn(),
    onOpenTerminal: vi.fn(),
    onOpenFolder: vi.fn(),
    onOpenRecentFolder: vi.fn(),
  };
  const utils = render(
    <WelcomePage
      hasWorkspace={hasWorkspace}
      workspaceName={workspaceName}
      platform={platform}
      version={version}
      {...handlers}
    />,
  );
  return { ...utils, ...handlers };
}

const startItems = (): HTMLElement[] =>
  within(screen.getByTestId("welcome-start")).getAllByRole("button");

describe("WelcomePage", () => {
  // 注意要用花括号：beforeEach 返回的函数会被 Vitest 当作清理函数调用
  beforeEach(() => {
    vi.mocked(getRecentWorkspaces).mockReset().mockReturnValue([]);
  });
  afterEach(cleanup);

  it("没有打开文件夹：开始操作是打开文件夹、新建 AI 对话、打开终端", () => {
    const { onOpenFolder, onNewChat, onOpenTerminal } = renderPage();
    const items = startItems();
    expect(items.map((item) => item.querySelector(".welcome-action-label")?.textContent)).toEqual([
      "打开文件夹",
      "新建 AI 对话",
      "打开终端",
    ]);
    expect(items[0].querySelector(".mc-kbd")).toBeNull();
    expect(items[1].querySelector(".mc-kbd")).toBeNull();
    expect(items[2].querySelector(".mc-kbd")?.textContent).toBe("⌘J");
    items.forEach((item) => fireEvent.click(item));
    expect(onOpenFolder).toHaveBeenCalledTimes(1);
    expect(onNewChat).toHaveBeenCalledTimes(1);
    expect(onOpenTerminal).toHaveBeenCalledTimes(1);
  });

  it("已打开文件夹：首项改为搜索并打开文件，不再提示打开文件夹", () => {
    const { onQuickOpen } = renderPage({ hasWorkspace: true, workspaceName: "demo-app" });
    const items = startItems();
    expect(items[0].querySelector(".welcome-action-label")?.textContent).toBe("搜索并打开文件");
    expect(items[0].querySelector(".mc-kbd")?.textContent).toBe("⌘P");
    fireEvent.click(items[0]);
    expect(onQuickOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("打开文件夹")).toBeNull();
    expect(screen.getByTestId("welcome-subtitle").textContent).toContain("demo-app");
  });

  it("Windows 上键帽写 Ctrl+…", () => {
    renderPage({ platform: "win" });
    const kbds = startItems().map((item) => item.querySelector(".mc-kbd")?.textContent ?? null);
    expect(kbds).toEqual([null, null, "Ctrl+J"]);
  });

  it("最近打开：显示名称、路径、时间，点击或回车恢复工作区", () => {
    vi.mocked(getRecentWorkspaces).mockReturnValue([
      { path: "/Users/me/code/alpha", name: "alpha", lastOpened: 1 },
      { path: "/Users/me/code/beta", name: "beta", lastOpened: 2 },
    ]);
    const { onOpenRecentFolder, container } = renderPage();
    expect(screen.getByText("最近打开")).toBeTruthy();
    const items = container.querySelectorAll(".welcome-recent-item");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("alpha");
    expect(items[0].textContent).toContain("/Users/me/code/alpha");
    expect(items[0].textContent).toContain("2 小时前");
    fireEvent.click(items[0]);
    fireEvent.keyDown(items[1], { key: "Enter" });
    expect(onOpenRecentFolder.mock.calls).toEqual([
      ["/Users/me/code/alpha"],
      ["/Users/me/code/beta"],
    ]);
  });

  it("最多显示 5 个最近项目", () => {
    vi.mocked(getRecentWorkspaces).mockReturnValue(
      Array.from({ length: 8 }, (_, i) => ({ path: `/p/${i}`, name: `p${i}`, lastOpened: i })),
    );
    const { container } = renderPage();
    expect(container.querySelectorAll(".welcome-recent-item")).toHaveLength(5);
  });

  it("没有最近项目时不出现小节标题；读取失败时页面照常显示", () => {
    renderPage();
    expect(screen.queryByText("最近打开")).toBeNull();
    cleanup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(getRecentWorkspaces).mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    renderPage();
    expect(startItems()).toHaveLength(3);
    expect(screen.queryByText("最近打开")).toBeNull();
    warn.mockRestore();
  });

  it("页脚有快捷键提示和版本号，没有图标字形和旧的宣传语", () => {
    const { container } = renderPage({ version: "0.1.0" });
    const footer = screen.getByTestId("welcome-footer");
    expect(footer.textContent).toContain("v0.1.0");
    expect(footer.textContent).toContain("⇧⌘P");
    expect(footer.textContent).toContain("⌘K");
    expect(iconGlyphs((container.textContent ?? "").replace(/[⇧]/g, ""))).toEqual([]);
    expect(screen.queryByText(/Powered by/i)).toBeNull();
    expect(screen.queryByText(/AI-NATIVE CODE EDITOR/)).toBeNull();
  });

  it("保留 .welcome 容器；样式里不用绝对或固定定位", () => {
    const { container } = renderPage();
    expect(container.querySelector(".welcome")).toBeTruthy();
    const css = readText("src/renderer/components/WelcomePage.css");
    expect(css).not.toMatch(/position:\s*(absolute|fixed)/);
  });

  it("“新建 AI 对话”不挂 ⌘L：那个键是开合面板，不是新建对话", () => {
    renderPage({ platform: "mac" });
    const start = screen.getByTestId("welcome-start");
    const row = within(start).getByRole("button", { name: /新建 AI 对话/ });
    expect(row.textContent).toBe("新建 AI 对话");
  });

  it("版本号来自应用本身；还不知道时不显示", () => {
    renderPage();
    expect(screen.getByTestId("welcome-footer").textContent).not.toMatch(/v\d/);
    cleanup();
    renderPage({ version: "1.2.3" });
    expect(screen.getByTestId("welcome-footer").textContent).toContain("v1.2.3");
  });
});
