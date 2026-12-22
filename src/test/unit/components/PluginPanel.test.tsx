/**
 * 插件面板：没有图标字形，“市场”与“已安装”两个入口仍然打开扩展市场。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { iconGlyphs } from "../styles/css-helpers";

const service = vi.hoisted(() => ({
  getInstalled: vi.fn(),
  getByCategory: vi.fn(),
  search: vi.fn(),
  checkUpdates: vi.fn(),
  getCategories: vi.fn(),
}));
const manager = vi.hoisted(() => ({
  listPlugins: vi.fn(),
  activate: vi.fn(),
  deactivate: vi.fn(),
}));
vi.mock("../../../core/plugins/marketplace", () => ({ marketplaceService: service }));
vi.mock("../../../core/plugins", () => ({
  getPluginManager: () => manager,
  marketplaceService: service,
}));

import { PluginPanel } from "../../../renderer/components/PluginPanel";

beforeEach(() => {
  for (const fn of [...Object.values(service), ...Object.values(manager)]) fn.mockReset();
  service.getInstalled.mockReturnValue([{ id: "a.one" }, { id: "b.two" }]);
  service.getByCategory.mockResolvedValue([]);
  service.checkUpdates.mockResolvedValue([]);
  service.getCategories.mockReturnValue([{ id: "all", name: "全部", icon: "📦" }]);
  manager.listPlugins.mockReturnValue([
    {
      manifest: {
        id: "demo.plugin",
        name: "Demo",
        version: "1.0.0",
        description: "示例插件",
        permissions: ["editor"],
      },
      state: "active",
    },
  ]);
});
afterEach(cleanup);

describe("PluginPanel", () => {
  it("没有图标字形，入口与已安装数量用文字", () => {
    const { container } = render(<PluginPanel />);
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
    expect(screen.getByRole("button", { name: "市场" })).toBeTruthy();
    expect(screen.getByText("已安装（2）")).toBeTruthy();
    expect(screen.getByText("Demo")).toBeTruthy();
  });

  it("点“市场”打开扩展市场", async () => {
    render(<PluginPanel />);
    fireEvent.click(screen.getByRole("button", { name: "市场" }));
    expect(await screen.findByRole("dialog", { name: "扩展市场" })).toBeTruthy();
  });
});
