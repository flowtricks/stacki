// The lint-audits channels on Desktop (shared/ipc/lintAuditsChannels.ts, docs/lint-audits.md): the audits the open
// project keeps in its own ESLint, Stylelint and Lighthouse CI. The work is electron/project/lintAudits/; this gives the
// service Desktop's ways: the resolved Node for the project's tools, the document actors for text, the in-place JSON and
// YAML editors, the app's one install runner, and a look for Chrome (never a launch). Only the open project is accepted;
// every answer is a value.
import { err } from '../../shared/core/result';
import { ensureToolPath, resolveNodeBin } from '../lib/nodeTools';
import { trackInstall } from '../preview/installActivity';
import { explorerRoot } from '../project/explorerPaths';
import { DEFAULT_LINT_HOST_PARTS, LintAuditsService } from '../project/lintAudits/lintAuditsService';
import { runCreateCommand } from '../project/starter';
import { editLintConfigText } from '../properties/lintAudits/lintConfigText';
import { silencedText } from '../properties/lintAudits/lintSilenceWrite';
import { desktopTextPort } from './desktopTextPort';
import type { MainHost } from './mainHost';

type Host = Pick<MainHost, 'ipcMain' | 'openProject' | 'noteAppWrite' | 'documents'>;

export function registerLintAuditsHandlers(host: Host): void {
  const service = new LintAuditsService({
    nodeBin: resolveNodeBin,
    port: (root) => desktopTextPort(root, host),
    editData: editLintConfigText,
    silenceText: silencedText,
    installRun: (program, args, cwd, onLog, options) => {
      // The package manager is a Node shim; a GUI launch has no PATH for it until this runs.
      ensureToolPath();
      return runCreateCommand(program, args, cwd, onLog, options);
    },
    ...DEFAULT_LINT_HOST_PARTS,
  });
  // The project the app has open, by the path it was opened with: the one the panel names.
  const rootOf = (projectPath: string): string | undefined => {
    const root = explorerRoot(projectPath, host.openProject());
    return root.ok ? root.value.lexical : undefined;
  };
  const notOpen = err({ code: 'no-project' as const });
  host.ipcMain.handle('lintAudits:status', async (_event, input) => {
    const root = rootOf(input.projectPath);
    return root === undefined ? notOpen : service.status(root);
  });
  host.ipcMain.handle('lintAudits:run', async (_event, input) => {
    const root = rootOf(input.projectPath);
    return root === undefined ? notOpen : service.run(root, input.request);
  });
  host.ipcMain.handle('lintAudits:cancel', (_event, input) => {
    const root = rootOf(input.projectPath);
    return root === undefined ? notOpen : service.cancel(root, input.request);
  });
  host.ipcMain.handle('lintAudits:plan', async (_event, input) => {
    const root = rootOf(input.projectPath);
    return root === undefined ? notOpen : service.plan(root, input.request);
  });
  host.ipcMain.handle('lintAudits:apply', async (_event, input) => {
    const root = rootOf(input.projectPath);
    if (root === undefined) {
      return notOpen;
    }
    // An install changes node_modules under the dev server; the preview hears it as Stacki's own install.
    return input.request.operation.kind === 'install' ? trackInstall(() => service.apply(root, input.request)) : service.apply(root, input.request);
  });
  host.ipcMain.handle('lintAudits:revert', async (_event, input) => {
    const root = rootOf(input.projectPath);
    return root === undefined ? notOpen : service.revert(root, input.request);
  });
}
