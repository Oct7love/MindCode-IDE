import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useComposerState } from "../../../renderer/components/AIPanel/hooks/useComposerState";

function setup(): {
  onSend: ReturnType<typeof vi.fn>;
  result: { current: ReturnType<typeof useComposerState> };
} {
  const onSend = vi.fn();
  const { result } = renderHook(() =>
    useComposerState({ onSend, onStop: vi.fn(), onPickerOpen: vi.fn(), isLoading: false }),
  );
  act(() => result.current.setInput("你好"));
  return { onSend, result };
}

const key = (init: Record<string, unknown>): React.KeyboardEvent =>
  ({ key: "Enter", shiftKey: false, preventDefault: vi.fn(), nativeEvent: {}, ...init }) as never;

describe("useComposerState 的回车发送", () => {
  it("回车发送并清空", () => {
    const { onSend, result } = setup();
    act(() => result.current.handleKeyDown(key({})));
    expect(onSend).toHaveBeenCalledWith("你好");
    expect(result.current.input).toBe("");
  });

  it("Shift+回车不发送", () => {
    const { onSend, result } = setup();
    act(() => result.current.handleKeyDown(key({ shiftKey: true })));
    expect(onSend).not.toHaveBeenCalled();
  });

  it("输入法正在选字时按回车是确认候选词，不发送", () => {
    const { onSend, result } = setup();
    act(() => result.current.handleKeyDown(key({ nativeEvent: { isComposing: true } })));
    act(() => result.current.handleKeyDown(key({ keyCode: 229 })));
    expect(onSend).not.toHaveBeenCalled();
    expect(result.current.input).toBe("你好");
  });

  it("canSend 为 false 时回车什么都不做：不发送，也不清掉已经输入的文字", () => {
    const onSend = vi.fn();
    const { result } = renderHook(() =>
      useComposerState({
        onSend,
        onStop: vi.fn(),
        onPickerOpen: vi.fn(),
        isLoading: true,
        canSend: false,
      }),
    );
    act(() => result.current.setInput("带图的消息"));
    act(() => result.current.handleKeyDown(key({})));
    expect(onSend).not.toHaveBeenCalled();
    expect(result.current.input).toBe("带图的消息");
  });
});
