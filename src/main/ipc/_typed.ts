/**
 * 类型化 IPC 注册/推送薄包装（M2 临时脚手架，M3 由 _middleware.ts 取代）。
 *
 * - 通道名与参数/返回类型全部由 shared/types/ipc.ts 的契约推导，写错通道名或形状在 tsc 阶段失败。
 * - 零运行时行为改变：仅透传 + 记录已注册通道（供契约一致性测试使用）。
 * - 主进程构建没有路径别名解析（P2-22），因此这里必须用相对路径导入 shared。
 */
import { ipcMain } from "electron";
import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from "electron";
import type {
  EventArgs,
  EventChannel,
  InvokeChannel,
  InvokeParams,
  InvokeResult,
  SendChannel,
  SendParams,
} from "../../shared/types/ipc";

const registered = { invoke: new Set<string>(), send: new Set<string>() };

export type InvokeHandler<K extends InvokeChannel> = (
  event: IpcMainInvokeEvent,
  ...params: InvokeParams<K>
) => InvokeResult<K> | Promise<InvokeResult<K>>;

export type SendListener<K extends SendChannel> = (
  event: IpcMainEvent,
  ...params: SendParams<K>
) => void | Promise<void>;

/** 类型化 ipcMain.handle */
export function typedHandle<K extends InvokeChannel>(channel: K, handler: InvokeHandler<K>): void {
  registered.invoke.add(channel);
  ipcMain.handle(channel, (event, ...args) => handler(event, ...(args as InvokeParams<K>)));
}

/** 类型化 ipcMain.on（renderer → main 单向） */
export function typedOn<K extends SendChannel>(channel: K, listener: SendListener<K>): void {
  registered.send.add(channel);
  ipcMain.on(channel, (event, ...args) => {
    void listener(event, ...(args as SendParams<K>));
  });
}

/** 类型化 webContents.send（main → renderer 推送）；target 为空或页面已销毁时静默 */
export function sendToRenderer<K extends EventChannel>(
  target: WebContents | null | undefined,
  channel: K,
  ...payload: EventArgs<K>
): void {
  // 关窗或退出后仍在返回的流（如 AI 行内补全）会推到已销毁的页面，Electron 会抛 "Object has been destroyed"（MC-113）
  if (!target || target.isDestroyed()) return;
  target.send(channel, ...payload);
}

/** 已注册通道快照（契约一致性测试用） */
export function getRegisteredChannels(): { invoke: string[]; send: string[] } {
  return { invoke: [...registered.invoke], send: [...registered.send] };
}

/** 仅测试使用 */
export function resetRegisteredChannelsForTest(): void {
  registered.invoke.clear();
  registered.send.clear();
}
