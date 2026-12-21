/**
 * 模型下拉框只显示模型目录里的型号（Claude 与 GPT），Agent 模式的白名单里没有 GPT。
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  MODELS,
  ModelPicker,
  TOOL_CAPABLE_MODELS,
} from "../../../renderer/components/AIPanel/ModelPicker";
import { MODEL_CATALOG } from "../../../shared/models/catalog";

describe("ModelPicker 的模型清单", () => {
  it("正好是目录里的 7 个模型，名字和说明来自目录", () => {
    expect(MODELS.map((m) => m.id)).toEqual(MODEL_CATALOG.map((m) => m.id));
    expect(MODELS.map((m) => m.name)).toEqual(MODEL_CATALOG.map((m) => m.label));
    expect(MODELS.every((m) => m.provider === "claude" || m.provider === "openai")).toBe(true);
  });

  it("Agent 模式的白名单里没有 GPT", () => {
    expect(TOOL_CAPABLE_MODELS).toEqual([
      "claude-fable-5-2",
      "claude-opus-5-5",
      "claude-sonnet-5-5",
      "claude-haiku-5-5",
    ]);
  });
});

describe("ModelPicker 下拉框", () => {
  it("展开后能看到 Claude 和 GPT 的型号，看不到已删除的供应商", () => {
    render(<ModelPicker model="claude-sonnet-5-5" onModelChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const options = screen.getAllByRole("option").map((o) => o.textContent || "");
    expect(options).toHaveLength(7);
    expect(options.some((t) => t.includes("Claude Fable 5.2"))).toBe(true);
    expect(options.some((t) => t.includes("GPT-6.2 Sol"))).toBe(true);
    for (const gone of ["DeepSeek", "Gemini", "GLM", "特价"])
      expect(options.some((t) => t.includes(gone))).toBe(false);
  });

  it("传入白名单时只显示白名单里的模型", () => {
    render(
      <ModelPicker
        model="claude-sonnet-5-5"
        onModelChange={vi.fn()}
        whitelist={TOOL_CAPABLE_MODELS}
      />,
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const options = screen.getAllByRole("option").map((o) => o.textContent || "");
    expect(options).toHaveLength(4);
    expect(options.some((t) => t.includes("GPT"))).toBe(false);
  });

  it("当前模型不在可选范围里时，按钮显示第一个可选模型而不是崩溃", () => {
    render(<ModelPicker model="deepseek-chat" onModelChange={vi.fn()} />);
    expect(screen.getByRole("button").textContent).toContain("Claude Fable 5.2");
  });

  it("点选一个模型会回调它的 ID", () => {
    const onModelChange = vi.fn();
    render(<ModelPicker model="claude-sonnet-5-5" onModelChange={onModelChange} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    fireEvent.click(screen.getByText("GPT-6 Luna"));
    expect(onModelChange).toHaveBeenCalledWith("gpt-6-luna");
  });
});
