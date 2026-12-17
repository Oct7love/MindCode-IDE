/**
 * 渲染进程因未保存的更改拦下窗口卸载（关窗、重载、退出）时，询问用户是否放弃这些更改。
 */
import { dialog, type BrowserWindow } from "electron";

const DISCARD = 0;

/** 只有用户选择“放弃更改”才放行卸载；回车与 Esc 都落在“取消”，编辑得以保留。 */
export function confirmDiscardOnUnload(
  win: BrowserWindow,
  event: { preventDefault(): void },
): void {
  const choice = dialog.showMessageBoxSync(win, {
    type: "warning",
    title: "未保存的更改",
    message: "有文件未保存",
    detail: "继续将丢弃这些更改。选择“取消”可以先保存。",
    buttons: ["放弃更改", "取消"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  // will-prevent-unload 中调用 preventDefault，表示忽略渲染进程的拦截、继续卸载
  if (choice === DISCARD) event.preventDefault();
}
