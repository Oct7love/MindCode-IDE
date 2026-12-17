/**
 * 窗口卸载（关窗、重载、退出）被渲染进程拦下后，主进程询问用户是否放弃未保存的更改。
 * Electron 约定：will-prevent-unload 里调用 event.preventDefault() 表示放行卸载。
 */
import type { BrowserWindow } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { showMessageBoxSync } = vi.hoisted(() => ({ showMessageBoxSync: vi.fn() }));
vi.mock("electron", () => ({ dialog: { showMessageBoxSync } }));

import { confirmDiscardOnUnload } from "../../../main/unsaved-changes-dialog";

const win = {} as BrowserWindow;

/** 模拟用户点击对话框上写着 label 的按钮（按文字找下标，与按钮顺序无关）。 */
function userClicks(label: string): void {
  showMessageBoxSync.mockImplementation((_win: unknown, options: { buttons: string[] }) =>
    options.buttons.indexOf(label),
  );
}

describe("窗口卸载前确认放弃未保存的更改", () => {
  beforeEach(() => {
    showMessageBoxSync.mockReset();
  });

  it("选择“放弃更改”时放行卸载", () => {
    userClicks("放弃更改");
    const event = { preventDefault: vi.fn() };

    confirmDiscardOnUnload(win, event);

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it("选择“取消”时保持拦截", () => {
    userClicks("取消");
    const event = { preventDefault: vi.fn() };

    confirmDiscardOnUnload(win, event);

    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("回车和 Esc 都落在“取消”上", () => {
    userClicks("取消");

    confirmDiscardOnUnload(win, { preventDefault: vi.fn() });

    const options = showMessageBoxSync.mock.calls[0][1];
    expect(options.buttons[options.defaultId]).toBe("取消");
    expect(options.buttons[options.cancelId]).toBe("取消");
  });
});
