import { create } from "zustand";
import type { SettingValue } from "../../shared/types/ipc";

const defaults = {
  "editor.fontSize": 14,
  "editor.tabSize": 2,
  "editor.insertSpaces": true,
  "editor.wordWrap": false,
  "editor.minimap": true,
  "editor.lineNumbers": true,
  "index.autoIndex": true,
  "review.autoReview": false,
};

type Key = keyof typeof defaults;
export const numberRanges: Record<string, [number, number]> = {
  "editor.fontSize": [8, 72],
  "editor.tabSize": [1, 16],
};

function valid(key: Key, value: unknown): value is boolean | number {
  const range = numberRanges[key];
  return range
    ? typeof value === "number" && Number.isInteger(value) && value >= range[0] && value <= range[1]
    : typeof value === "boolean";
}

export const useEditorSettings = create(() => ({ ...defaults, ready: false }));

// 加载期间用户可能已经改了设置，迟到的旧值不能盖掉新值。
const revisions = new Map<string, number>();
export async function loadEditorSettings(): Promise<void> {
  await Promise.all(
    (Object.keys(defaults) as Key[]).map(async (key) => {
      const revision = revisions.get(key);
      try {
        const value = await window.mindcode?.settings?.get?.(key);
        if (revision === revisions.get(key) && valid(key, value)) {
          useEditorSettings.setState({ [key]: value });
        }
      } catch (error) {
        console.warn("无法读取设置", key, error);
      }
    }),
  );
  useEditorSettings.setState({ ready: true });
}

export async function saveSetting(id: string, value: SettingValue): Promise<void> {
  if (Object.hasOwn(defaults, id)) {
    if (!valid(id as Key, value)) return;
    revisions.set(id, (revisions.get(id) ?? 0) + 1);
    useEditorSettings.setState({ [id]: value });
  }
  try {
    await window.mindcode?.settings?.set?.(id, value);
  } catch (error) {
    console.warn("无法保存设置", id, error);
  }
}
