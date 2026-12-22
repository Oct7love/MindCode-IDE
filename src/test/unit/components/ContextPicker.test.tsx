import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ContextPicker } from "../../../renderer/components/AIPanel/ContextPicker";
import { ConversationList } from "../../../renderer/components/AIPanel/ConversationList";
import { useAIStore, useFileStore } from "../../../renderer/stores";
import { iconGlyphs } from "../styles/css-helpers";

describe("ContextPicker", () => {
  beforeEach(() => {
    useFileStore.setState({
      workspaceRoot: "/ws",
      fileTree: [{ name: "index.ts", type: "file", path: "/ws/index.ts" }],
    });
    vi.stubGlobal("mindcode", {
      fs: {
        readFile: vi.fn().mockResolvedValue({ success: true, data: "x" }),
        getAllFiles: vi.fn().mockResolvedValue({ success: true, data: ["/ws/src/index.ts"] }),
      },
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("菜单列出八种上下文，名称是中文，图标是线性图标", () => {
    const { container } = render(<ContextPicker isOpen onClose={vi.fn()} />);
    const items = [...container.querySelectorAll(".context-picker-item")];
    expect(items.map((i) => i.querySelector(".context-picker-label")?.textContent)).toEqual([
      "文件",
      "当前选区",
      "目录",
      "符号",
      "语义搜索",
      "网络搜索",
      "文档",
      "Git 历史",
    ]);
    expect(items.every((i) => i.querySelector("svg"))).toBe(true);
    expect(items[0].querySelector(".context-picker-keyword")?.textContent).toBe("@file");
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("选中一个文件后加入的上下文，名称里不带图标字形", async () => {
    const addContext = vi.fn();
    useAIStore.setState({ addContext });
    const { container } = render(<ContextPicker isOpen onClose={vi.fn()} />);
    fireEvent.click(container.querySelector(".context-picker-item") as HTMLElement);
    fireEvent.change(container.querySelector(".context-picker-search") as HTMLElement, {
      target: { value: "ind" },
    });
    const result = await screen.findByText("index.ts");
    fireEvent.click(result);
    await vi.waitFor(() => expect(addContext).toHaveBeenCalledTimes(1));
    expect(addContext.mock.calls[0][0].label).toBe("index.ts");
    expect(addContext.mock.calls[0][0].type).toBe("file");
  });

  it("返回按钮有可读的名称", () => {
    const { container } = render(<ContextPicker isOpen onClose={vi.fn()} />);
    fireEvent.click(container.querySelector(".context-picker-item") as HTMLElement);
    expect(screen.getByRole("button", { name: "返回" })).toBeTruthy();
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });
  it("可以按下沿定位：贴着输入框上方，不管列表实际有多高", () => {
    const { container } = render(
      <ContextPicker isOpen onClose={vi.fn()} position={{ x: 24, bottom: 130 }} />,
    );
    const picker = container.querySelector(".context-picker") as HTMLElement;
    expect(picker.style.position).toBe("fixed");
    expect(picker.style.left).toBe("24px");
    expect(picker.style.bottom).toBe("130px");
    expect(picker.style.top).toBe("");
  });

  it("按上沿定位的写法仍然可用", () => {
    const { container } = render(
      <ContextPicker isOpen onClose={vi.fn()} position={{ x: 24, y: 80 }} />,
    );
    const picker = container.querySelector(".context-picker") as HTMLElement;
    expect(picker.style.top).toBe("80px");
    expect(picker.style.bottom).toBe("");
  });
});

describe("ConversationList", () => {
  afterEach(cleanup);

  it("列出对话，没有图标字形", () => {
    useAIStore.setState({
      conversations: [
        {
          id: "c1",
          title: "重构登录流程",
          messages: [],
          createdAt: "2026-12-22T10:00:00",
          model: "m",
        },
        {
          id: "c2",
          title: "另一个对话",
          messages: [],
          createdAt: "2026-12-21T10:00:00",
          model: "m",
        },
      ],
      activeConversationId: "c1",
    });
    const { container } = render(<ConversationList isOpen onClose={vi.fn()} />);
    expect(container.textContent).toContain("重构登录流程");
    expect(container.textContent).toContain("2 个对话");
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("没有对话时的空状态也不用字形", () => {
    useAIStore.setState({ conversations: [], activeConversationId: "x" });
    const { container } = render(<ConversationList isOpen onClose={vi.fn()} />);
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });
});
