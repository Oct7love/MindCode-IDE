import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useImageAttachments } from "../../../renderer/components/AIPanel/hooks/useImageAttachments";
import { modelsWith, MODEL_CATALOG } from "../../../shared/models/catalog";

const VISION_MODEL = modelsWith("vision")[0];
const TEXT_ONLY_MODEL = MODEL_CATALOG.find((m) => !m.capabilities.vision)?.id;

const png = (name = "a.png"): File => new File(["x"], name, { type: "image/png" });
const showMessageBox = vi.fn();

describe("useImageAttachments", () => {
  beforeEach(() => {
    showMessageBox.mockClear();
    vi.stubGlobal("mindcode", { dialog: { showMessageBox } });
    URL.createObjectURL = vi.fn(() => "blob:mock");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("目录里确实有一个不支持图片的模型（否则下面的用例没有意义）", () => {
    expect(TEXT_ONLY_MODEL).toBeTruthy();
  });

  it("支持图片的模型：添加图片文件，非图片被忽略", async () => {
    const { result } = renderHook(() => useImageAttachments(VISION_MODEL));
    expect(result.current.supportsVision).toBe(true);
    act(() =>
      result.current.addFiles([png(), new File(["t"], "notes.txt", { type: "text/plain" })]),
    );
    await waitFor(() => expect(result.current.images).toHaveLength(1));
    expect(result.current.images[0].name).toBe("a.png");
    expect(result.current.images[0].mimeType).toBe("image/png");
    expect(result.current.images[0].data.startsWith("data:image/png")).toBe(true);
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it("不支持图片的模型：不添加，并明确告知", () => {
    const { result } = renderHook(() => useImageAttachments(TEXT_ONLY_MODEL as string));
    expect(result.current.supportsVision).toBe(false);
    act(() => result.current.addFiles([png()]));
    expect(result.current.images).toHaveLength(0);
    expect(showMessageBox).toHaveBeenCalledTimes(1);
    expect(showMessageBox.mock.calls[0][0].message).toContain("当前模型暂不支持图片输入");
  });

  it("不支持图片的模型：只有非图片文件时不打扰", () => {
    const { result } = renderHook(() => useImageAttachments(TEXT_ONLY_MODEL as string));
    act(() => result.current.addFiles([new File(["t"], "notes.txt", { type: "text/plain" })]));
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it("移除后可以撤销；没有可撤销的操作时返回 false", async () => {
    const { result } = renderHook(() => useImageAttachments(VISION_MODEL));
    expect(result.current.undo()).toBe(false);
    act(() => result.current.addFiles([png()]));
    await waitFor(() => expect(result.current.images).toHaveLength(1));
    act(() => result.current.removeImage(result.current.images[0].id));
    expect(result.current.images).toHaveLength(0);
    let undone = false;
    act(() => {
      undone = result.current.undo();
    });
    expect(undone).toBe(true);
    expect(result.current.images).toHaveLength(1);
  });

  it("clear 清空并释放预览地址", async () => {
    const { result } = renderHook(() => useImageAttachments(VISION_MODEL));
    act(() => result.current.addFiles([png()]));
    await waitFor(() => expect(result.current.images).toHaveLength(1));
    act(() => result.current.clear());
    expect(result.current.images).toHaveLength(0);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock");
    expect(result.current.undo()).toBe(false);
  });
});
