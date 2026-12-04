// The dependency install on open (shared/ipc/dependencyInstall.ts): `deps:ensure`, `deps:retry` and `deps:output`.
// The service itself is electron/project/dependencies/dependencyInstalls.ts; what a change to the packages means for
// the rest of main (the content config reader, the CMS panel) is here, so the service stays free of Electron.
import { stopService } from '../content/contentConfig';
import { ensureToolPath } from '../lib/nodeTools';
import { trackInstall } from '../preview/installActivity';
import { runCreateCommand } from '../project/starter';
import { setDependencyInstallHost, type DependencyInstalls } from '../project/dependencies/dependencyInstalls';
import type { DevProjectChange } from '../../shared/ipc/devServerControl';
import type { MainHost } from './mainHost';

export function registerDependencyHandlers({ ipcMain, send, assertInProject }: Pick<MainHost, 'ipcMain' | 'send' | 'assertInProject'>): DependencyInstalls {
  const installs = setDependencyInstallHost({
    notify: (notice) => send('deps:state', notice),
    run: (manager, argumentsList, directory, onLog, options) => {
      // `npm`, `pnpm` and Yarn are Node shims and Bun lives in ~/.bun/bin: the PATH the Dock gives has neither.
      ensureToolPath();
      return trackInstall(() => runCreateCommand(manager, argumentsList, directory, onLog, { timeoutMs: options.timeoutMs }));
    },
    changed: (projectPath) => dependenciesChanged(send, projectPath),
  });
  // The project is the open one: these never install into a folder the window has not opened.
  ipcMain.handle('deps:ensure', (_event, { projectPath }) => installs.ensure(assertInProject(projectPath)));
  ipcMain.handle('deps:retry', (_event, { projectPath }) => installs.retry(assertInProject(projectPath)));
  ipcMain.handle('deps:output', (_event, { projectPath }) => installs.output(assertInProject(projectPath)));
  return installs;
}

/**
 * The packages under a project changed (an install of Stacki's, or one run in a terminal): the content config reader
 * bundles again with what is installed now, and the panels that read collections ask again.
 */
export function dependenciesChanged(send: MainHost['send'], projectPath: string): void {
  stopService(projectPath);
  send('cms:changed', {});
}

/** `send` for the restart watcher: a `dependencies` trigger also tells the content layer (dependenciesChanged). */
export function dependencyAwareSend(send: MainHost['send'], projectPath: string): (channel: 'dev:projectChange', change: DevProjectChange) => void {
  return (channel, change) => {
    if (change.kind === 'trigger') {
      if (change.triggers.includes('dependencies')) {
        dependenciesChanged(send, projectPath);
      }
    }
    send(channel, change);
  };
}
