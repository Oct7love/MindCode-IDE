/** 状态栏里的语言服务状态：只有一个圆点，语言名已经写在它左边 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LSPStatus } from "../../../renderer/components/LSP/LSPStatus";

const client = vi.hoisted(() => ({ state: "running" }));
vi.mock("../../../renderer/services/lspProviders", () => ({
  lspClients: new Map([
    [
      "typescript",
      {
        getState: () => client.state,
        getInfo: () => ({ capabilities: { hoverProvider: true } }),
      },
    ],
  ]),
}));

afterEach(cleanup);

describe("LSPStatus", () => {
  it("不重复写语言名；状态有读得出来的文字", () => {
    const { container } = render(<LSPStatus currentLanguage="typescript" />);
    expect(container.textContent).toBe("");
    expect(screen.getByRole("img", { name: "语言服务运行中" })).toBeTruthy();
    cleanup();
    render(<LSPStatus currentLanguage="rust" />);
    expect(screen.getByRole("img", { name: "语言服务未启动" })).toBeTruthy();
  });

  it("悬停时列出能力", () => {
    const { container } = render(<LSPStatus currentLanguage="typescript" />);
    fireEvent.mouseEnter(container.querySelector(".lsp-status")!);
    expect(screen.getByText("语言服务能力")).toBeTruthy();
    expect(screen.getByText("悬停提示").closest(".cap-active")).toBeTruthy();
  });
});
