/**
 * 设置页：行内补全在第一期关闭，三个补全相关的选项不显示；界面文案中文，开关是真正的 switch。
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { iconGlyphs } from "../styles/css-helpers";

const { completionAvailable } = vi.hoisted(() => ({ completionAvailable: { value: false } }));
vi.mock("../../../shared/models/catalog", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isInlineCompletionAvailable: (): boolean => completionAvailable.value,
}));

import { useEditorSettings } from "../../../renderer/stores/useEditorSettings";
import { SettingsView } from "../../../renderer/components/SettingsView";

const COMPLETION_LABELS = ["代码补全", "补全模型", "补全延迟（毫秒）"];

const settings = { get: vi.fn(), set: vi.fn() };

describe("SettingsView", () => {
  beforeEach(() => {
    useEditorSettings.setState(useEditorSettings.getInitialState());
    completionAvailable.value = false;
    settings.get.mockReset().mockResolvedValue(undefined);
    settings.set.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("mindcode", { settings });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("行内补全关闭时不显示补全相关的三项，其他设置照常显示", () => {
    render(<SettingsView />);
    for (const label of COMPLETION_LABELS) expect(screen.queryByText(label)).toBeNull();
    expect(screen.getByText("字号")).toBeTruthy();
  });

  it("行内补全开放时显示这三项，补全模型的选项来自模型目录", () => {
    completionAvailable.value = true;
    render(<SettingsView />);
    for (const label of COMPLETION_LABELS) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText("Claude Haiku 5.5")).toBeTruthy();
    expect(screen.queryByText("DeepSeek Coder")).toBeNull();
  });

  it("搜索框、分类与各项标题都是中文，设置键名保留", () => {
    const { container } = render(<SettingsView />);
    expect(screen.getByPlaceholderText("搜索设置")).toBeTruthy();
    const cats = within(screen.getByRole("group", { name: "分类" }));
    expect(cats.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "全部",
      "编辑器",
      "供应商",
      "AI 权限",
      "索引",
      "Git",
    ]);
    const text = container.textContent ?? "";
    for (const english of [
      "Font Size",
      "Tab Size",
      "Word Wrap",
      "Minimap",
      "Line Numbers",
      "Auto Index",
      "Auto Review",
      "Editor",
      "Indexing",
      "All",
    ]) {
      expect(text).not.toContain(english);
    }
    expect(text).toContain("editor.fontSize");
    expect(iconGlyphs(text)).toEqual([]);
  });

  it("标题和控件在同一行，说明与键名在下面占满整行，不被控件挤窄", () => {
    const { container } = render(<SettingsView />);
    for (const item of container.querySelectorAll(".settings-item")) {
      const [head, desc, key] = [...item.children];
      expect(head.querySelector("button, input, select")).toBeTruthy();
      expect(head.querySelector(".settings-item-label")).toBeTruthy();
      expect(desc.className).toBe("settings-item-desc");
      if (head.textContent?.includes("管理供应商")) expect(key).toBeUndefined();
      else expect(key.className).toBe("settings-item-key");
    }
  });

  it("在 AI 权限页直接指向清理按钮，重新检查失败也不重复指路", async () => {
    const prompt = "请在设置的 AI 权限中重新检查。";
    const trial = { available: true, enabled: false, recovery: true, message: prompt };
    const agentApproval = vi.fn(async ({ action }: { action: string }) =>
      action === "recover" ? { success: false, trial, error: prompt } : { success: true, trial },
    );
    vi.stubGlobal("mindcode", { settings, agentApproval });
    render(<SettingsView />);
    fireEvent.click(screen.getByRole("button", { name: "AI 权限" }));
    const button = await screen.findByRole("button", { name: "重新检查并清理副本" });
    expect(screen.getByText(/请点击下方按钮重新检查并清理副本/)).toBeTruthy();
    expect(screen.queryByText(prompt)).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByText("仍未确认副本已清理，请稍后重新检查。")).toBeTruthy();
    expect(screen.queryByText(prompt)).toBeNull();
  });

  it("读到已保存的值后显示出来", async () => {
    settings.get.mockImplementation(async (id: string) =>
      id === "editor.wordWrap" ? true : undefined,
    );
    render(<SettingsView />);
    const toggle = screen.getByRole("switch", { name: "自动换行" });
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
  });

  it("开关是 switch：点击后翻转并保存", () => {
    render(<SettingsView />);
    const toggle = screen.getByRole("switch", { name: "小地图" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(settings.set).toHaveBeenCalledWith("editor.minimap", false);
  });

  it("数字项保存成数值", () => {
    render(<SettingsView />);
    fireEvent.change(screen.getByRole("spinbutton", { name: "字号" }), {
      target: { value: "16" },
    });
    expect(settings.set).toHaveBeenCalledWith("editor.fontSize", 16);
  });

  it("点分类只留该分类；搜索按标题、说明和设置键名匹配，没有结果时有说明", () => {
    render(<SettingsView />);
    const git = screen.getByRole("button", { name: "Git" });
    expect(git.classList.contains("mc-filter")).toBe(true);
    fireEvent.click(git);
    expect(git.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("自动审查")).toBeTruthy();
    expect(screen.queryByText("字号")).toBeNull();

    const search = screen.getByPlaceholderText("搜索设置");
    fireEvent.change(search, { target: { value: "wordWrap" } });
    expect(screen.getByText("自动换行")).toBeTruthy();
    expect(screen.queryByText("自动审查")).toBeNull();
    expect(git.getAttribute("aria-pressed")).toBe("false");

    fireEvent.change(search, { target: { value: "不存在的设置" } });
    expect(screen.getByText("没有匹配的设置")).toBeTruthy();
  });
});
