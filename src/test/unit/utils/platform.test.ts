import { describe, it, expect } from "vitest";
import {
  detectPlatform,
  formatShortcut,
  macTrafficLightInset,
} from "../../../renderer/utils/platform";

describe("detectPlatform", () => {
  it("按 UA 识别 macOS、Windows，其余按 Linux 处理", () => {
    expect(
      detectPlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) MindCode/0.3.0 Chrome/124.0.6367.243 Electron/30.5.1 Safari/537.36",
      ),
    ).toBe("mac");
    expect(
      detectPlatform(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Electron/30.5.1",
      ),
    ).toBe("win");
    expect(detectPlatform("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36")).toBe("linux");
  });

  it("未知或空的 UA 不崩溃，按 Linux 处理", () => {
    expect(detectPlatform("")).toBe("linux");
    expect(detectPlatform("SomethingNew/1.0")).toBe("linux");
    expect(detectPlatform("MachineBrowser/2.0 (X11; Linux x86_64)")).toBe("linux");
  });
});

describe("formatShortcut", () => {
  it("macOS 用符号、修饰键按 ⌃⌥⇧⌘ 的顺序、不加分隔符", () => {
    expect(formatShortcut("Mod+P", "mac")).toBe("⌘P");
    expect(formatShortcut("Mod+L", "mac")).toBe("⌘L");
    expect(formatShortcut("Mod+Shift+F", "mac")).toBe("⇧⌘F");
    expect(formatShortcut("Mod+Alt+Shift+p", "mac")).toBe("⌥⇧⌘P");
    expect(formatShortcut("Mod+`", "mac")).toBe("⌘`");
    expect(formatShortcut("Ctrl+`", "mac")).toBe("⌃`");
    expect(formatShortcut("Mod+,", "mac")).toBe("⌘,");
  });

  it("Windows 与 Linux 用 Ctrl+…，按 Ctrl、Alt、Shift 的顺序", () => {
    expect(formatShortcut("Mod+P", "win")).toBe("Ctrl+P");
    expect(formatShortcut("Mod+K", "win")).toBe("Ctrl+K");
    expect(formatShortcut("Mod+Shift+F", "linux")).toBe("Ctrl+Shift+F");
    expect(formatShortcut("Mod+Alt+Shift+p", "win")).toBe("Ctrl+Alt+Shift+P");
    expect(formatShortcut("Ctrl+`", "win")).toBe("Ctrl+`");
  });

  it("具名按键：macOS 用符号，其余平台原样", () => {
    expect(formatShortcut("Enter", "mac")).toBe("↵");
    expect(formatShortcut("Enter", "win")).toBe("Enter");
    expect(formatShortcut("Shift+Enter", "mac")).toBe("⇧↵");
    expect(formatShortcut("Shift+Enter", "win")).toBe("Shift+Enter");
    expect(formatShortcut("Escape", "mac")).toBe("Esc");
    expect(formatShortcut("Backspace", "mac")).toBe("⌫");
    expect(formatShortcut("F5", "mac")).toBe("F5");
    expect(formatShortcut("F5", "win")).toBe("F5");
  });

  it("修饰键的书写顺序不影响结果", () => {
    expect(formatShortcut("Shift+Mod+F", "mac")).toBe("⇧⌘F");
    expect(formatShortcut("Shift+Mod+F", "win")).toBe("Ctrl+Shift+F");
  });
});

describe("macTrafficLightInset", () => {
  it("没有缩放时是 72px", () => {
    expect(macTrafficLightInset(1440, 1440)).toBe(72);
  });

  it("页面缩小后 CSS 像素变小，留白相应加大，Logo 不会钻到红绿灯下面", () => {
    expect(macTrafficLightInset(1440, 1800)).toBe(90);
  });

  it("页面放大后留白相应减小", () => {
    expect(macTrafficLightInset(1440, 1152)).toBe(58);
  });

  it("取不到窗口宽度时退回 72px", () => {
    expect(macTrafficLightInset(0, 0)).toBe(72);
    expect(macTrafficLightInset(1440, 0)).toBe(72);
    expect(macTrafficLightInset(Number.NaN, 1440)).toBe(72);
  });
});
