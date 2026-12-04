// Code intelligence's IPC (docs/contracts.md, "Code intelligence"): a question about a file of the open project goes to
// the intelligence process (electron/lib/codeIntel/host.ts), and a format request to the project's own formatter: its
// Prettier in a short-lived process (electron/lib/codeFormat/projectPrettier.ts), or its Biome or Vite+ command
// (electron/project/formatting/). Only the open project is answered.
import { UNAVAILABLE, type CodeFormatReply } from '../../shared/ipc/codeIntel';
import { formatInUtilityProcess, type FormatUtility } from '../lib/codeFormat/projectPrettier';
import { createIntelHost, type IntelChild, type IntelHost } from '../lib/codeIntel/host';
import { codeFormatReplyOf, formatTextIn, routeCodeFormat } from '../project/formatting/formatService';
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
  host.ipcMain.handle('code:format', async (_event, request) => {
    const root = explorerRoot(request.projectPath, host.openProject());
    if (!root.ok) {
      return NOT_OPEN;
    }
    // The project's formatter choice decides where the text goes (docs/formatting.md): Prettier in the utility process
    // as before, Biome or Vite+ through their own command, or an answer at once (off, not installed, Astro plugin missing).
    const route = routeCodeFormat(root.value.lexical, request.path);
    switch (route.kind) {
      case 'reply':
        return route.reply;
      case 'cli':
        return codeFormatReplyOf(await formatTextIn(root.value.lexical, request.path, request.text), request.text);
      case 'prettier':
        return formatInUtilityProcess(options.utility, { root: root.value.lexical, file: lexicalPath(root.value, request.path), text: request.text });
      default: {
        const exhaustive: never = route;
        return exhaustive;
      }
    }
  });
  return intel;
}
