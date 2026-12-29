// Opens a web source's https page in the person's own browser through the host's safe external opener. Only an
// https address is opened, so an answer can never make the app open another scheme or a file on this computer.
import { parseOkResult } from '../../../../../shared/ipc/smallResults';
import { parseIpcPayload } from '../../../../../shared/ipc/ipcPayloads';

export async function openWebPage(url: string): Promise<void> {
  if (!url.startsWith('https://')) {
    throw new Error('Only an https link is opened.');
  }
  parseOkResult(await window.avb.openExternal(parseIpcPayload('shell:openExternal', url)));
}
