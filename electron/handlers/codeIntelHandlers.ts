// Code intelligence's IPC (docs/contracts.md, "Code intelligence"): a question about a file of the open project goes to
// the intelligence process (electron/lib/codeIntel/host.ts), and a format request to a short-lived process running the
// project's own Prettier (electron/lib/codeFormat/projectPrettier.ts). Only the open project is answered.
import { UNAVAILABLE, type CodeFormatReply } from '../../shared/ipc/codeIntel';
import { formatInUtilityProcess, type FormatUtility } from '../lib/codeFormat/projectPrettier';
import { createIntelHost, type IntelChild, type IntelHost } from '../lib/codeIntel/host';
import { explorerRoot, lexicalPath } from '../project/explorerPaths';
import type { MainHost } from './mainHost';

const NOT_OPEN: CodeFormatReply = { kind: 'failed', message: 'This project is not the one open.' };

export function registerCodeIntelHandlers(
  host: Pick<MainHost, 'ipcMain' | 'openProject'>,
  options: { readonly spawn: () => IntelChild; readonly utility: FormatUtility },
): IntelHost {
  const intel = createIntelHost({
    spawn: options.spawn,
    now: Date.now,
    setTimer: (action, delayMs) => {
      const handle = setTimeout(action, delayMs);
      handle.unref?.();
      return { cancel: () => clearTimeout(handle) };
    },
    log: (message) => console.error(message),
  });
  host.ipcMain.handle('codeIntel:request', (_event, request) => {
    const root = explorerRoot(request.projectPath, host.openProject());
    return root.ok ? intel.request({ ...request, projectPath: root.value.lexical }) : UNAVAILABLE;
  });
  host.ipcMain.handle('code:format', (_event, request) => {
    const root = explorerRoot(request.projectPath, host.openProject());
    if (!root.ok) {
      return NOT_OPEN;
    }
    return formatInUtilityProcess(options.utility, { root: root.value.lexical, file: lexicalPath(root.value, request.path), text: request.text });
  });
  return intel;
}
