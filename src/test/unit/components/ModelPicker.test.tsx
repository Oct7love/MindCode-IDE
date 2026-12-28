/**
 * 下拉框仅显示已配置来源，Agent 白名单只包含支持工具的模型。
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  MODELS,
  ModelPicker,
  TOOL_CAPABLE_MODELS,
} from "../../../renderer/components/AIPanel/ModelPicker";
import { MODEL_CATALOG } from "../../../shared/models/catalog";
import { iconGlyphs } from "../styles/css-helpers";

import { beforeEach } from "vitest";
import { useFixtureProviders, choices } from "../providerFixture";
beforeEach(useFixtureProviders);
afterEach(cleanup);

describe("ModelPicker 的模型清单", () => {
  it("正好是目录里的 14 个模型，名字和说明来自目录", () => {
    expect(MODELS.map((m) => m.id)).toEqual(MODEL_CATALOG.map((m) => m.id));
    expect(MODELS.map((m) => m.name)).toEqual(MODEL_CATALOG.map((m) => m.label));
    expect(new Set(MODELS.map((m) => m.provider))).toEqual(
      new Set(["claude", "openai", "deepseek", "gemini"]),
    );
  });

  it("Agent 模式的白名单里没有 GPT", () => {
    expect(TOOL_CAPABLE_MODELS).toEqual([
      "claude-fable-5-2",
      "claude-opus-5-6",
      "claude-sonnet-5-6",
      "claude-haiku-5-5",
    ]);
  });
});

describe("ModelPicker 下拉框", () => {
  it("仅配置 Claude 和 GPT 时看不到其他供应商", () => {
    render(<ModelPicker model="anthropic::v1::claude-sonnet-5-6" onModelChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const options = screen.getAllByRole("option").map((o) => o.textContent || "");
    expect(options).toHaveLength(8);
    expect(options.some((t) => t.includes("Claude Fable 5.2"))).toBe(true);
    expect(options.some((t) => t.includes("GPT-6.2 Sol"))).toBe(true);
    for (const gone of ["DeepSeek", "Gemini", "GLM", "特价"])
      expect(options.some((t) => t.includes(gone))).toBe(false);
  });

  it("传入白名单时只显示白名单里的模型", () => {
    render(
      <ModelPicker
        model="anthropic::v1::claude-sonnet-5-6"
        onModelChange={vi.fn()}
        whitelist={choices.filter((m) => m.toolCapable).map((m) => m.id)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const options = screen.getAllByRole("option").map((o) => o.textContent || "");
    expect(options).toHaveLength(4);
    expect(options.some((t) => t.includes("GPT"))).toBe(false);
  });

  it("当前模型不在可选范围里时，等待用户重新选择，不能误显示其他来源", () => {
    render(<ModelPicker model="deepseek-chat" onModelChange={vi.fn()} />);
    expect(screen.getByRole("button").textContent).toContain("选择模型");
  });

  it("点选一个模型会回调它的 ID", () => {
    const onModelChange = vi.fn();
    render(<ModelPicker model="anthropic::v1::claude-sonnet-5-6" onModelChange={onModelChange} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    fireEvent.click(screen.getByText("GPT-6 Luna"));
    expect(onModelChange).toHaveBeenCalledWith("openai::v1::gpt-6-luna");
  });
});

describe("ModelPicker 的外观", () => {
  it("每个模型带家族标记，不再有图标字段", () => {
    for (const model of MODELS) {
      expect(["claude", "gpt", "deepseek", "gemini"]).toContain(model.family);
      expect(model).not.toHaveProperty("icon");
    }
  });

  it("触发器显示完整的型号名（只写“Claude”分不清是哪个型号），并带提示", () => {
    render(
      <ModelPicker model="anthropic::v1::claude-sonnet-5-6" onModelChange={vi.fn()} compact />,
    );
    const trigger = screen.getByRole("button");
    expect(trigger.querySelector(".ai-model-name")?.textContent).toBe("Claude Sonnet 5.6");
    expect(trigger.querySelector(".ai-selected-provider")?.textContent).toBe("Anthropic 官方");
    expect(trigger.getAttribute("title")).toContain("Claude Sonnet 5.6 · Anthropic 官方");
    expect(trigger.querySelector("svg[data-family='claude']")).toBeTruthy();
  });

  it("下拉按厂商分成两组，显示实际供应商名；不再每行重复同样的标记", () => {
    render(<ModelPicker model="anthropic::v1::claude-sonnet-5-6" onModelChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const list = screen.getByRole("listbox");
    const groups = within(list).getAllByRole("group");
    expect(groups.map((g) => g.querySelector(".ai-model-group")?.textContent)).toEqual([
      "Anthropic 官方",
      "OpenAI 官方",
    ]);
    expect(within(groups[0]).getAllByRole("option", { name: /^Claude/ })).toHaveLength(4);
    expect(within(groups[1]).getAllByRole("option", { name: /^GPT/ })).toHaveLength(4);
    expect(within(list).getAllByRole("option")).toHaveLength(8);
    expect(list.querySelectorAll("svg[data-family]")).toHaveLength(0);
    const current = screen.getByRole("option", { selected: true });
    expect(current.textContent).toContain("Claude Sonnet 5.6");
    expect(current.querySelector(".ai-model-option-check")).toBeTruthy();
    expect(iconGlyphs(document.body.textContent ?? "")).toEqual([]);
  });

  it("只有一家的模型时没有分隔线", () => {
    render(
      <ModelPicker
        model="anthropic::v1::claude-sonnet-5-6"
        onModelChange={vi.fn()}
        whitelist={choices.filter((m) => m.toolCapable).map((m) => m.id)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.queryByRole("separator")).toBeNull();
  });
});
