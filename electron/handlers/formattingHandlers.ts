// The formatting IPC (shared/ipc/formatting.ts, docs/formatting.md): only the project the app has open is accepted, and
// every answer is a value, so the renderer's save never waits on or fails with formatting.
import { err } from '../../shared/core/result';
import { explorerRoot } from '../project/explorerPaths';
import { formatInfoOf, formatTextIn } from '../project/formatting/formatService';
import { addPrettierAstroSupport } from '../project/formatting/prettierAstroSetup';
import { ensureToolPath } from '../lib/nodeTools';
import { trackInstall } from '../preview/installActivity';
import { runCreateCommand } from '../project/starter';
import type { MainHost } from './mainHost';

export function registerFormattingHandlers(host: Pick<MainHost, 'ipcMain' | 'openProject'>): void {
  const { ipcMain, openProject } = host;
  ipcMain.handle('format:info', (_event, { projectPath }) => {
    const root = explorerRoot(projectPath, openProject());
    if (!root.ok) {
      throw new Error('Formatting: the project is not open');
    }
    return formatInfoOf(root.value.lexical);
  });
  ipcMain.handle('format:text', async (_event, { projectPath, path: file, text }) => {
    const root = explorerRoot(projectPath, openProject());
    if (!root.ok) {
      return err({ code: 'no-project' as const });
    }
    return formatTextIn(root.value.lexical, file, text);
  });
  // "Add Astro support to Prettier": the one safe installer, as the sitemap setup uses it (seoHandlers.ts).
  ipcMain.handle('format:addAstroSupport', async (_event, { projectPath }) => {
    const root = explorerRoot(projectPath, openProject());
    if (!root.ok) {
      return err({ code: 'no-project' as const });
    }
    return trackInstall(() =>
      addPrettierAstroSupport(root.value.lexical, (program, args, cwd, onLog, options) => {
        // The package manager is a Node shim; a GUI launch has no PATH for it until this runs.
        ensureToolPath();
        return runCreateCommand(program, args, cwd, onLog, options);
      }),
    );
  });
}
