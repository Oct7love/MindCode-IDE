import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { UserMessageBlock } from "../../../renderer/components/AIPanel/UserMessageBlock";
import { contextRefs } from "../../../renderer/components/AIPanel/contextRefs";
import type { ContextItem, Message } from "../../../renderer/stores";
import { iconGlyphs } from "../styles/css-helpers";

vi.mock("../../../renderer/components/MarkdownRenderer", () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <div data-testid="md">{content}</div>,
}));

const base: Message = {
  id: "m1",
  role: "user",
  content: "帮我看看这个函数",
  timestamp: new Date(),
};

const CONTEXTS: ContextItem[] = [
  {
    id: "c1",
    type: "file",
    label: "index.ts",
    data: { path: "/ws/src/index.ts", content: "SECRET" },
  },
  { id: "c2", type: "folder", label: "utils", data: { path: "/ws/src/utils" } },
];

describe("UserMessageBlock", () => {
  afterEach(cleanup);

  it("没有角色标签，正文只有一层块", () => {
    const { container } = render(<UserMessageBlock message={base} />);
    const root = container.querySelector(".unified-msg.unified-msg-user") as HTMLElement;
    expect(root).toBeTruthy();
    expect(container.textContent).not.toContain("You");
    expect(root.querySelector(".unified-msg-role")).toBeNull();
    expect(root.querySelectorAll(".unified-msg-body")).toHaveLength(1);
    expect(root.querySelector(".unified-msg-body [data-testid='md']")?.textContent).toBe(
      "帮我看看这个函数",
    );
  });

  it("旧消息没有 contexts：不显示引用标签，也不报错", () => {
    const { container } = render(<UserMessageBlock message={base} />);
    expect(container.querySelector(".unified-msg-refs")).toBeNull();
  });

  it("引用的上下文显示成正文上方的小标签，带线性图标和路径提示", () => {
    const message = { ...base, contexts: contextRefs(CONTEXTS) };
    const { container } = render(<UserMessageBlock message={message} />);
    const refs = container.querySelector(".unified-msg-refs") as HTMLElement;
    const body = container.querySelector(".unified-msg-body") as HTMLElement;
    expect(refs.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const tags = [...refs.querySelectorAll(".unified-msg-ref")] as HTMLElement[];
    expect(tags.map((t) => t.textContent)).toEqual(["index.ts", "utils"]);
    expect(tags[0].title).toBe("/ws/src/index.ts");
    expect(tags.every((t) => t.querySelector("svg"))).toBe(true);
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("引用和上一条一样时不重复显示标签", () => {
    const message = { ...base, contexts: contextRefs(CONTEXTS) };
    const { container } = render(<UserMessageBlock message={message} hideRefs />);
    expect(container.querySelector(".unified-msg-refs")).toBeNull();
  });

  it("带图片的消息在正文块里显示图片", () => {
    const message: Message = {
      ...base,
      images: [
        {
          id: "i1",
          data: "data:image/png;base64,AA",
          mimeType: "image/png",
          name: "a.png",
          size: 2,
        },
      ],
    };
    const { container } = render(<UserMessageBlock message={message} />);
    expect(container.querySelectorAll(".unified-msg-body .unified-msg-image")).toHaveLength(1);
  });
});

describe("contextRefs", () => {
  it("只保留类型、名称和路径，不把文件内容存进对话记录", () => {
    expect(contextRefs(CONTEXTS)).toEqual([
      { id: "c1", type: "file", label: "index.ts", data: { path: "/ws/src/index.ts" } },
      { id: "c2", type: "folder", label: "utils", data: { path: "/ws/src/utils" } },
    ]);
    expect(JSON.stringify(contextRefs(CONTEXTS))).not.toContain("SECRET");
  });

  it("没有上下文时返回 undefined（消息上不留空数组）", () => {
    expect(contextRefs([])).toBeUndefined();
  });
});
