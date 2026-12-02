// The renderer's side of `dev:restartServer` and `dev:projectChange` (shared/ipc/devServerControl.ts): the request
// is parsed before it is sent, and every reply and event before anything here sees it.
import { parseIpcPayload } from '../../../../shared/ipc/ipcPayloads';
import {
  parseDevProjectChange,
  parseDevRestartReply,
  type DevProjectChange,
  type DevRestartReply,
  type DevRestartRequest,
} from '../../../../shared/ipc/devServerControl';

/** Whether this window's main process has the channels: a newer renderer can outrun an older main in development. */
export function serverControlAvailable(): boolean {
  return typeof window.avb.restartDevServer === 'function' && typeof window.avb.onDevProjectChange === 'function';
}

export function restartPreviewServer(request: DevRestartRequest): Promise<DevRestartReply> {
  const payload = parseIpcPayload('dev:restartServer', request);
  return window.avb.restartDevServer(payload).then(parseDevRestartReply);
}

export function onDevProjectChange(callback: (change: DevProjectChange) => void): () => void {
  return window.avb.onDevProjectChange((input) => callback(parseDevProjectChange(input)));
}
