/**
 * 设置页：行内补全在第一期关闭，三个补全相关的选项不显示。
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { completionAvailable } = vi.hoisted(() => ({ completionAvailable: { value: false } }));
vi.mock("../../../shared/models/catalog", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isInlineCompletionAvailable: (): boolean => completionAvailable.value,
}));

import { SettingsView } from "../../../renderer/components/SettingsView";

const COMPLETION_LABELS = ["Code Completion", "Completion Model", "Completion Delay (ms)"];

describe("SettingsView", () => {
  it("行内补全关闭时不显示补全相关的三项，其他设置照常显示", () => {
    completionAvailable.value = false;
    render(<SettingsView />);
    for (const label of COMPLETION_LABELS) expect(screen.queryByText(label)).toBeNull();
    expect(screen.getByText("Font Size")).toBeTruthy();
  });

  it("行内补全开放时显示这三项，补全模型的选项来自模型目录", () => {
    completionAvailable.value = true;
    render(<SettingsView />);
    for (const label of COMPLETION_LABELS) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText("Claude Haiku 5.5")).toBeTruthy();
    expect(screen.queryByText("DeepSeek Coder")).toBeNull();
    completionAvailable.value = false;
  });
});
