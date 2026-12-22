/**
 * 扩展面板（侧栏）与扩展市场弹层：中文文案、没有图标字形、成排的“安装”是次级按钮，
 * 安装 / 卸载 / 搜索仍然走 marketplaceService。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { iconGlyphs } from "../styles/css-helpers";
import type { ExtensionInfo } from "../../../core/plugins/marketplace";

const service = vi.hoisted(() => ({
  getInstalled: vi.fn(),
  getFeatured: vi.fn(),
  search: vi.fn(),
  getByCategory: vi.fn(),
  install: vi.fn(),
  uninstall: vi.fn(),
  setEnabled: vi.fn(),
  update: vi.fn(),
  checkUpdates: vi.fn(),
  getCategories: vi.fn(),
}));
vi.mock("../../../core/plugins/marketplace", () => ({ marketplaceService: service }));

import { ExtensionsPanel } from "../../../renderer/components/ExtensionsPanel";
import { ExtensionMarketplace } from "../../../renderer/components/ExtensionMarketplace";

function ext(over: Partial<ExtensionInfo>): ExtensionInfo {
  return {
    id: "dracula-theme.theme-dracula",
    name: "theme-dracula",
    displayName: "Dracula Official",
    description: "Official Dracula Theme",
    version: "2.25.1",
    author: "Dracula Theme",
    icon: "🧛",
    category: "theme",
    tags: ["theme", "dark"],
    downloads: 5_000_000,
    rating: 4.8,
    ...over,
  };
}

const DRACULA = ext({});
const NORD = ext({ id: "arctic.nord", displayName: "Nord", downloads: 9_500, rating: 4.72 });

beforeEach(() => {
  for (const fn of Object.values(service)) fn.mockReset();
  service.getInstalled.mockReturnValue([]);
  service.getFeatured.mockResolvedValue([DRACULA, NORD]);
  service.search.mockResolvedValue([]);
  service.getByCategory.mockResolvedValue([DRACULA, NORD]);
  service.install.mockResolvedValue(true);
  service.uninstall.mockResolvedValue(true);
  service.checkUpdates.mockResolvedValue([]);
  service.getCategories.mockReturnValue([
    { id: "all", name: "全部", icon: "📦" },
    { id: "theme", name: "主题", icon: "🎨" },
  ]);
});
afterEach(cleanup);

describe("ExtensionsPanel（侧栏）", () => {
  it("推荐列表：中文文案，下载量与评分用文字，没有图标字形", async () => {
    const { container } = render(<ExtensionsPanel />);
    await screen.findByText("Dracula Official");
    expect(screen.getByPlaceholderText("搜索扩展")).toBeTruthy();
    expect(screen.getByText("推荐（Open VSX）")).toBeTruthy();
    expect(screen.getByText("下载 500 万 · 评分 4.8")).toBeTruthy();
    expect(screen.getByText("下载 9500 · 评分 4.7")).toBeTruthy();
    const text = container.textContent ?? "";
    for (const english of ["Install", "Search extensions", "Recommended", "Open Marketplace"]) {
      expect(text).not.toContain(english);
    }
    expect(iconGlyphs(text)).toEqual([]);
  });

  it("成排的“安装”是次级按钮，不是主按钮", async () => {
    render(<ExtensionsPanel />);
    await screen.findByText("Dracula Official");
    const buttons = screen.getAllByRole("button", { name: /^安装/ });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button.classList.contains("mc-button")).toBe(true);
      expect(button.classList.contains("mc-button--primary")).toBe(false);
    }
  });

  it("点“安装”调用安装并刷新列表", async () => {
    render(<ExtensionsPanel />);
    await screen.findByText("Dracula Official");
    service.getFeatured.mockResolvedValue([{ ...DRACULA, installed: true }, NORD]);
    fireEvent.click(screen.getByRole("button", { name: "安装 Dracula Official" }));
    await waitFor(() => expect(service.install).toHaveBeenCalledWith(DRACULA.id));
    expect(await screen.findByText("已安装")).toBeTruthy();
  });

  it("安装失败时在该行说明，按钮回到可点", async () => {
    service.install.mockResolvedValue(false);
    render(<ExtensionsPanel />);
    await screen.findByText("Dracula Official");
    fireEvent.click(screen.getByRole("button", { name: "安装 Dracula Official" }));
    expect(await screen.findByText("安装失败")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "安装 Dracula Official" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("搜索没有结果时有说明；标题变成“搜索结果”", async () => {
    render(<ExtensionsPanel />);
    await screen.findByText("Dracula Official");
    fireEvent.change(screen.getByPlaceholderText("搜索扩展"), { target: { value: "zzz" } });
    expect(await screen.findByText("没有匹配的扩展")).toBeTruthy();
    expect(service.search).toHaveBeenCalledWith("zzz");
    expect(screen.getByText("搜索结果")).toBeTruthy();
  });

  it("列表读取出错时不会一直停在加载中，可以重试", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    service.getFeatured.mockRejectedValueOnce(new Error("boom"));
    render(<ExtensionsPanel />);
    expect(await screen.findByText("扩展列表加载失败")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("Dracula Official")).toBeTruthy();
    logged.mockRestore();
  });

  it("已安装的扩展可以卸载", async () => {
    service.getInstalled.mockReturnValue([{ ...NORD, installed: true, enabled: true }]);
    render(<ExtensionsPanel />);
    expect(await screen.findByText("已安装（1）")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "卸载 Nord" }));
    await waitFor(() => expect(service.uninstall).toHaveBeenCalledWith(NORD.id));
  });

  it("“打开扩展市场”打开弹层，关闭后弹层消失", async () => {
    render(<ExtensionsPanel />);
    await screen.findByText("Dracula Official");
    fireEvent.click(screen.getByRole("button", { name: "打开扩展市场" }));
    const dialog = await screen.findByRole("dialog", { name: "扩展市场" });
    fireEvent.click(within(dialog).getByRole("button", { name: "关闭" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "扩展市场" })).toBeNull());
  });
});

describe("ExtensionMarketplace（弹层）", () => {
  it("没有图标字形（分类数据里带的 Emoji 也不显示），安装按钮是次级按钮", async () => {
    render(<ExtensionMarketplace isOpen onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "扩展市场" });
    await within(dialog).findByText("Dracula Official");
    expect(iconGlyphs(dialog.textContent ?? "")).toEqual([]);
    expect(within(dialog).getByRole("button", { name: "主题" })).toBeTruthy();
    const install = within(dialog).getByRole("button", { name: "安装 Dracula Official" });
    expect(install.classList.contains("mc-button--primary")).toBe(false);
  });

  it("安装前先确认权限；高风险权限有文字警告；确认后才安装", async () => {
    service.getByCategory.mockResolvedValue([
      { ...DRACULA, permissions: ["editor", "terminal"] } as ExtensionInfo,
    ]);
    render(<ExtensionMarketplace isOpen onClose={() => {}} />);
    await screen.findByText("Dracula Official");
    fireEvent.click(screen.getByRole("button", { name: "安装 Dracula Official" }));
    const confirm = await screen.findByRole("alertdialog", { name: "权限确认" });
    expect(within(confirm).getByText("终端命令执行")).toBeTruthy();
    expect(within(confirm).getByText("高风险")).toBeTruthy();
    expect(iconGlyphs(confirm.textContent ?? "")).toEqual([]);
    expect(service.install).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "确认安装" }));
    await waitFor(() => expect(service.install).toHaveBeenCalledWith(DRACULA.id));
  });

  it("打包工具自动加的内部标签（以 __ 开头）不显示，其余最多显示三个", async () => {
    service.getByCategory.mockResolvedValue([
      ext({ tags: ["__web_extension", "color-theme", "__ext_vue", "dark", "official", "extra"] }),
    ]);
    render(<ExtensionMarketplace isOpen onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "扩展市场" });
    await within(dialog).findByText("Dracula Official");
    expect(within(dialog).queryByText("__web_extension")).toBeNull();
    expect(within(dialog).queryByText("__ext_vue")).toBeNull();
    for (const tag of ["color-theme", "dark", "official"]) {
      expect(within(dialog).getByText(tag)).toBeTruthy();
    }
    expect(within(dialog).queryByText("extra")).toBeNull();
  });

  it("列表读取出错时说明是加载失败而不是“没有匹配”，可以重试", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    service.getByCategory.mockRejectedValueOnce(new Error("boom"));
    render(<ExtensionMarketplace isOpen onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "扩展市场" });
    expect(await within(dialog).findByText("扩展列表加载失败")).toBeTruthy();
    expect(within(dialog).queryByText("没有找到匹配的扩展")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "重试" }));
    expect(await within(dialog).findByText("Dracula Official")).toBeTruthy();
    expect(within(dialog).queryByText("扩展列表加载失败")).toBeNull();
    logged.mockRestore();
  });

  it("没有匹配的扩展时有说明；按 Escape 关闭", async () => {
    service.getByCategory.mockResolvedValue([]);
    const onClose = vi.fn();
    render(<ExtensionMarketplace isOpen onClose={onClose} />);
    expect(await screen.findByText("没有找到匹配的扩展")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog", { name: "扩展市场" }), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
