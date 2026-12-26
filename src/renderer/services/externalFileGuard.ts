/**
 * 磁盘被外部修改时：干净缓冲可重载；dirty 缓冲进入冲突，绝不静默覆盖。
 */
import type { EncodingId } from "../../shared/types/encoding";
import { useFileStore } from "../stores/useFileStore";
import { wasOwnWrite } from "./ownWriteMemory";

export { rememberOwnWrite } from "./ownWriteMemory";

export function applyExternalDiskChange(
  path: string,
  diskContent: string,
  now = Date.now(),
  encoding?: EncodingId,
  source: "watcher" | "discard" = "watcher",
): "ignored" | "reloaded" | "conflict" {
  if (source === "watcher" && wasOwnWrite(path, now)) {
    return "ignored";
  }
  const store = useFileStore.getState();
  const file = store.openFiles.find((f) => f.path === path && !f.isUntitled && !f.isPreview);
  if (!file) return "ignored";
  if (diskContent === file.content && (!encoding || encoding === file.diskEncoding))
    return "ignored";
  if (!file.isDirty) {
    store.reloadFromDisk(file.id, diskContent, encoding);
    return "reloaded";
  }
  store.setConflict(file.id, diskContent, encoding);
  return "conflict";
}

// Git checkout 不经过编辑器写入 IPC。放弃成功后主动读盘，不能被刚才保存的去重时间窗吞掉。
export async function refreshAfterDiscard(root: string, relative: string): Promise<void> {
  const normalize = (path: string): string => path.replace(/\\/g, "/").replace(/\/+$/, "");
  const target = normalize(root) + "/" + normalize(relative);
  const tab = useFileStore
    .getState()
    .openFiles.find((f) => !f.isPreview && !f.isUntitled && normalize(f.path) === target);
  if (!tab) return;
  const result = await window.mindcode.fs.readFile(tab.path);
  if (!result.success || result.lossless === false || typeof result.data !== "string") {
    throw new Error(result.error || "无法无损读取文件，请选择正确的编码重新打开");
  }
  if (!useFileStore.getState().openFiles.some((f) => f.id === tab.id && f.path === tab.path))
    return;
  applyExternalDiskChange(tab.path, result.data, Date.now(), result.encoding, "discard");
}
