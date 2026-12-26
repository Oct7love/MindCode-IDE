import type React from "react";

/**
 * 这次按键归输入法：选字时的回车是确认候选词、方向键是换候选词、Esc 是取消拼音，
 * 界面不能当成“执行”“换一项”“关闭”。
 */
export function isImeKey(e: React.KeyboardEvent | KeyboardEvent): boolean {
  const key = "nativeEvent" in e ? e.nativeEvent : e;
  return key.isComposing || key.keyCode === 229;
}
