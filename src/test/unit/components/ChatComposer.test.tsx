import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChatComposer } from "../../../renderer/components/AIPanel/ChatComposer";
import { FOCUS_AI_INPUT_EVENT } from "../../../renderer/components/AIPanel/newConversation";
import type { ImageAttachments } from "../../../renderer/components/AIPanel/hooks/useImageAttachments";
import type { ContextItem, ImageAttachment } from "../../../renderer/stores";
import { iconGlyphs } from "../styles/css-helpers";

vi.mock("../../../renderer/components/AIPanel/ModelPicker", () => ({
  ModelPicker: ({ model }: { model: string }) => <div data-testid="model-stub">{model}</div>,
}));

const IMAGE: ImageAttachment = {
  id: "img1",
  data: "data:image/png;base64,AAAA",
  mimeType: "image/png",
  name: "shot.png",
  size: 4,
};

const CONTEXT: ContextItem = {
  id: "ctx1",
  type: "file",
  label: "index.ts",
  data: { path: "/ws/src/index.ts" },
};

type Props = React.ComponentProps<typeof ChatComposer>;

function attachmentsWith(overrides: Partial<ImageAttachments> = {}): ImageAttachments {
  return {
    images: [],
    supportsVision: true,
    addFiles: vi.fn(),
    removeImage: vi.fn(),
    undo: vi.fn(() => false),
    clear: vi.fn(),
    ...overrides,
  };
}

function renderComposer(overrides: Partial<Props> = {}): { props: Props; container: HTMLElement } {
  const props: Props = {
    input: "",
    textareaRef: createRef<HTMLTextAreaElement>(),
    onInputChange: vi.fn(),
    onKeyDown: vi.fn(),
    onSend: vi.fn(),
    onStop: vi.fn(),
    isLoading: false,
    contexts: [],
    onRemoveContext: vi.fn(),
    attachments: attachmentsWith(),
    onOpenPicker: vi.fn(),
    mode: "chat",
    onModeChange: vi.fn(),
    model: "claude-sonnet-5-5",
    onModelChange: vi.fn(),
    queueCount: 0,
    onClearQueue: vi.fn(),
    ...overrides,
  };
  const { container } = render(<ChatComposer {...props} />);
  return { props, container };
}

const imageFile = (): File => new File(["x"], "a.png", { type: "image/png" });

describe("ChatComposer", () => {
  afterEach(cleanup);

  it("只有一层表面：textarea、工具栏都在同一个 .ai-composer-surface 里", () => {
    const { container } = renderComposer();
    const surfaces = container.querySelectorAll(".ai-composer .ai-composer-surface");
    expect(surfaces).toHaveLength(1);
    const surface = surfaces[0];
    expect(surface.querySelector(".ai-composer-input textarea")).toBeTruthy();
    expect(surface.querySelector(".ai-composer-footer .ai-mode-trigger")).toBeTruthy();
    expect(surface.querySelector(".ai-composer-footer [data-testid='model-stub']")).toBeTruthy();
    expect(surface.querySelector(".ai-composer-send")).toBeTruthy();
  });

  it("@ 按钮打开上下文选择器；已引用的上下文显示成药丸并可移除", () => {
    const { props, container } = renderComposer({ contexts: [CONTEXT] });
    fireEvent.click(screen.getByTestId("composer-context"));
    expect(props.onOpenPicker).toHaveBeenCalledTimes(1);
    const chip = container.querySelector(".ai-composer-top .ai-context-chip") as HTMLElement;
    expect(chip.textContent).toContain("index.ts");
    fireEvent.click(chip.querySelector("button") as HTMLElement);
    expect(props.onRemoveContext).toHaveBeenCalledWith("ctx1");
  });

  it("在 @ 按钮上按下鼠标不会被当成“点了选择器外面”：再点一次才能把打开的选择器关掉", () => {
    renderComposer();
    const outside = vi.fn();
    document.addEventListener("mousedown", outside);
    fireEvent.mouseDown(screen.getByTestId("composer-context"));
    document.removeEventListener("mousedown", outside);
    expect(outside).not.toHaveBeenCalled();
  });

  it("附件按钮：选中的图片交给 addFiles", () => {
    const { props, container } = renderComposer();
    const attach = screen.getByTestId("composer-attach") as HTMLButtonElement;
    expect(attach.disabled).toBe(false);
    expect(attach.title).toBe("添加图片");
    const picker = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(picker.accept).toBe("image/*");
    const file = imageFile();
    fireEvent.change(picker, { target: { files: [file] } });
    expect(props.attachments.addFiles).toHaveBeenCalledWith([file]);
  });

  it("模型不支持图片：附件按钮置灰并说明原因", () => {
    renderComposer({ attachments: attachmentsWith({ supportsVision: false }) });
    const attach = screen.getByTestId("composer-attach") as HTMLButtonElement;
    expect(attach.disabled).toBe(true);
    expect(attach.title).toBe("当前模型暂不支持图片输入");
  });

  it("粘贴图片交给 addFiles；粘贴纯文本不拦截", () => {
    const { props, container } = renderComposer();
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    const file = imageFile();
    fireEvent.paste(textarea, {
      clipboardData: { items: [{ type: "image/png", getAsFile: () => file }] },
    });
    expect(props.attachments.addFiles).toHaveBeenCalledWith([file]);

    (props.attachments.addFiles as ReturnType<typeof vi.fn>).mockClear();
    fireEvent.paste(textarea, {
      clipboardData: { items: [{ type: "text/plain", getAsFile: () => null }] },
    });
    expect(props.attachments.addFiles).not.toHaveBeenCalled();
  });

  it("拖入图片交给 addFiles", () => {
    const { props, container } = renderComposer();
    const surface = container.querySelector(".ai-composer-surface") as HTMLElement;
    const file = imageFile();
    fireEvent.drop(surface, { dataTransfer: { files: [file] } });
    expect(props.attachments.addFiles).toHaveBeenCalledWith([file]);
  });

  it("已添加的图片显示缩略图，可移除", () => {
    const attachments = attachmentsWith({ images: [IMAGE] });
    const { container } = renderComposer({ attachments });
    const thumb = container.querySelector(".ai-composer-top .ai-composer-img") as HTMLElement;
    expect(thumb).toBeTruthy();
    fireEvent.click(thumb.querySelector("button") as HTMLElement);
    expect(attachments.removeImage).toHaveBeenCalledWith("img1");
  });

  it("没有内容时不能发送；有文字或有图片时可以", () => {
    const first = renderComposer();
    expect((first.container.querySelector(".ai-composer-send") as HTMLButtonElement).disabled).toBe(
      true,
    );
    cleanup();
    const withText = renderComposer({ input: "你好" });
    const send = withText.container.querySelector(".ai-composer-send") as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(withText.props.onSend).toHaveBeenCalledTimes(1);
    cleanup();
    const withImage = renderComposer({ attachments: attachmentsWith({ images: [IMAGE] }) });
    expect(
      (withImage.container.querySelector(".ai-composer-send") as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("生成中：发送按钮换成停止按钮", () => {
    const { props, container } = renderComposer({ isLoading: true });
    expect(container.querySelector(".ai-composer-send")).toBeNull();
    const stop = container.querySelector(".ai-composer-stop") as HTMLButtonElement;
    fireEvent.click(stop);
    expect(props.onStop).toHaveBeenCalledTimes(1);
  });

  it("撤销键：输入框为空且有可撤销的图片操作时撤销图片，否则交给外层", () => {
    const attachments = attachmentsWith({ undo: vi.fn(() => true) });
    const { props, container } = renderComposer({ attachments });
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    fireEvent.keyDown(textarea, { key: "z", metaKey: true });
    expect(attachments.undo).toHaveBeenCalledTimes(1);
    expect(props.onKeyDown).not.toHaveBeenCalled();
    fireEvent.keyDown(textarea, { key: "a" });
    expect(props.onKeyDown).toHaveBeenCalledTimes(1);
  });

  it("排队中的消息数显示在表面上方，可清空", () => {
    const { props } = renderComposer({ queueCount: 2 });
    expect(screen.getByText(/2 条消息排队中/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "清空队列" }));
    expect(props.onClearQueue).toHaveBeenCalledTimes(1);
  });

  it("收到“聚焦 AI 输入框”的请求时把光标放进输入框（欢迎页的“新建 AI 对话”用它）", () => {
    const textareaRef = createRef<HTMLTextAreaElement>();
    renderComposer({ textareaRef });
    expect(document.activeElement).not.toBe(textareaRef.current);
    act(() => {
      window.dispatchEvent(new Event(FOCUS_AI_INPUT_EVENT));
    });
    expect(document.activeElement).toBe(textareaRef.current);
  });

  it("没有图标字形", () => {
    const { container } = renderComposer({
      contexts: [CONTEXT],
      attachments: attachmentsWith({ images: [IMAGE] }),
      queueCount: 1,
    });
    expect(iconGlyphs(container.textContent ?? "")).toEqual([]);
  });

  it("回复生成中又附了图片：说明图片要等回复结束再发（排队只支持文字）", () => {
    renderComposer({ isLoading: true, attachments: attachmentsWith({ images: [IMAGE] }) });
    expect(screen.getByRole("status").textContent).toBe("带图片的消息要等这条回复结束后才能发送");
    cleanup();
    renderComposer({ isLoading: false, attachments: attachmentsWith({ images: [IMAGE] }) });
    expect(screen.queryByText("带图片的消息要等这条回复结束后才能发送")).toBeNull();
  });

  it("只接管带文件的拖放：把选中的文字拖进输入框时不拦截", () => {
    const { props, container } = renderComposer();
    const surface = container.querySelector(".ai-composer-surface") as HTMLElement;
    // fireEvent 返回 false 表示事件被 preventDefault 了
    expect(
      fireEvent.dragOver(surface, { dataTransfer: { types: ["text/plain"], files: [] } }),
    ).toBe(true);
    expect(surface.classList.contains("dragging")).toBe(false);
    expect(fireEvent.drop(surface, { dataTransfer: { types: ["text/plain"], files: [] } })).toBe(
      true,
    );
    expect(props.attachments.addFiles).not.toHaveBeenCalled();

    expect(fireEvent.dragOver(surface, { dataTransfer: { types: ["Files"], files: [] } })).toBe(
      false,
    );
    expect(surface.classList.contains("dragging")).toBe(true);
  });
});
