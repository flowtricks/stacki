// One contract for all invoke channels. Payload parsers run in main before
// side effects; result types are checked at registration. Rejected operating
// errors keep Electron's existing Promise-rejection channel during migration.
import type { IpcChannel, IpcPayloads } from './ipcPayloads';
import type { IpcResults } from './ipcResults';
export { parseIpcPayload, IPC_PAYLOADS } from './ipcPayloads';
export type { IpcChannel, IpcPayloads } from './ipcPayloads';
export type { IpcResults } from './ipcResults';

export type IpcContract = {
  readonly [K in IpcChannel]: {
    readonly payload: IpcPayloads[K];
    readonly result: IpcResults[K];
  };
};

/** window.avb as the renderer sees it: one method per contracted channel. */
export type AvbBridge = {
  readonly [K in keyof IpcContract]: (payload: IpcContract[K]['payload']) => Promise<IpcContract[K]['result']>;
};
