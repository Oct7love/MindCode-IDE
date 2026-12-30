/**
 * useComposerState - 输入框状态管理
 * 处理输入内容、自动增高、快捷键、@提及触发
 */
import { useState, useRef, useCallback, useEffect } from "react";

interface ComposerStateOptions {
  onSend: (input: string) => void | boolean;
  onStop: () => void;
  onPickerOpen: (pos: { x: number; y: number }) => void;
  isLoading: boolean;
  /** 现在按回车能不能发送（默认能）。为 false 时回车不发送，也不清空输入 */
  canSend?: boolean;
  canMention?: boolean;
}

export function useComposerState(options: ComposerStateOptions) {
  const { onSend, onStop, onPickerOpen, isLoading, canSend = true, canMention = true } = options;
  const [input, setInput] = useState("");
  const [showPicker, setShowPicker] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // 自动调整 textarea 高度
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 160) + "px";
    }
  }, [input]);

  // 键盘事件处理
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // 输入法正在选字：这次按键属于输入法（回车是确认候选词），不当作快捷键处理
      if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
      // Enter 发送（Shift+Enter 换行）
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (input.trim() && canSend) {
          if (onSend(input) !== false) setInput("");
        }
      }
      // Escape 停止
      if (e.key === "Escape" && isLoading) {
        e.preventDefault();
        onStop();
      }
      // @ 触发上下文选择器
      if (canMention && e.key === "@" && !showPicker) {
        const rect = textareaRef.current?.getBoundingClientRect();
        if (rect) {
          onPickerOpen({ x: rect.left, y: rect.top - 330 });
        }
        setTimeout(() => setShowPicker(true), 50);
      }
    },
    [input, isLoading, canSend, canMention, showPicker, onSend, onStop, onPickerOpen],
  );

  // 输入变化处理
  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const value = e.target.value;
      setInput(value);
      // @ 触发上下文选择器
      if (canMention && value.endsWith("@") && !showPicker) {
        const rect = textareaRef.current?.getBoundingClientRect();
        if (rect) {
          onPickerOpen({ x: rect.left, y: rect.top - 330 });
        }
        setShowPicker(true);
      }
    },
    [showPicker, canMention, onPickerOpen],
  );

  // 发送处理
  const handleSend = useCallback(() => {
    if (input.trim()) {
      if (onSend(input) !== false) setInput("");
    }
  }, [input, onSend]);

  // 关闭选择器时移除尾部 @
  const closePicker = useCallback(() => {
    setShowPicker(false);
    setInput((prev) => prev.replace(/@$/, ""));
  }, []);

  return {
    input,
    setInput,
    textareaRef,
    showPicker,
    setShowPicker,
    closePicker,
    handleKeyDown,
    handleInputChange,
    handleSend,
  };
}
