/**
 * 离开前的未保存保护：判定条件与关闭标签一致（isDirty），
 * 供切换文件夹与窗口卸载（关窗、重载、退出）共用。
 */
import { useFileStore } from "../stores";

const DISCARD_ON_FOLDER_SWITCH = "有文件未保存，打开其他文件夹将丢弃这些更改。确定继续吗？";

/**
 * 是否有未保存的打开文件。AI 预览标签创建时就被标为 isDirty，但没改过的预览只是对话内容的副本，
 * 而且无法保存，计入会让每次离开都弹框；所以预览只在内容偏离打开时的基准后才算。
 */
export function hasUnsavedChanges(): boolean {
  const { openFiles, lastSavedById } = useFileStore.getState();
  return openFiles.some((f) => (f.isPreview ? f.content !== lastSavedById[f.id] : f.isDirty));
}

/** 有未保存的更改时拦下窗口卸载（关窗、重载、退出），由主进程弹窗询问是否放弃。 */
export function blockUnloadIfUnsaved(event: BeforeUnloadEvent): void {
  if (!hasUnsavedChanges()) return;
  event.preventDefault();
  // Electron 不弹浏览器自带的离开提示，只取消卸载；官方文档要求显式设置 returnValue
  event.returnValue = false;
}

/** 切换文件夹前调用：没有未保存的更改，或用户同意放弃时返回 true。 */
export function confirmFolderSwitch(): boolean {
  return !hasUnsavedChanges() || window.confirm(DISCARD_ON_FOLDER_SWITCH);
}
