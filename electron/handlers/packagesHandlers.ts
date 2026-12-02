// The Packages screen's channels on Desktop. The work is electron/project/packages/; this resolves the open project
// and gives the service Desktop's ways: the package manager and the test build through the one command runner the
// app uses for installs (starter.ts, bounded and cancellable), the registry through safeFetch, consent kept in the
// app's data folder, astro.config through the document actors, saved history through git, and the tools' versions
// from this computer. Desktop does not enforce project roles (electron/handlers/roleAccess.ts): the person owns the
// files, so their calls carry every permission, and the screen decides what a previewed role is offered.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import type { PackageFilesState } from '../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../shared/properties/packages/packagesLimits';
import { commit } from '../git/gitSnapshot';
import { ensureToolPath, git, nodeCliCommand, resolveNodeBin, run } from '../lib/nodeTools';
import { requestPreviewRestart } from '../lib/previewRestart';
import { safeFetch } from '../lib/safeFetch/safeFetch';
import { fileMemory } from '../project/packages/packagesMemory';
import { PackagesService } from '../project/packages/packagesService';
import { runCreateCommand } from '../project/starter';
import type { MainHost } from './mainHost';
import { desktopTextPort } from './siteSettingsHandlers';

type Host = Pick<MainHost, 'ipcMain' | 'assertInProject' | 'noteAppWrite' | 'documents'>;

const DESKTOP_CALLER = { packages: true, code: true } as const;
const GIT_TIMEOUT_MS = 15_000;

async function toolVersion(program: string, cwd: string): Promise<string | undefined> {
  try {
    const { stdout } = await run(program, ['--version'], cwd, { timeout: PACKAGES_LIMITS.versionMsMax });
    const version = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/.exec(stdout)?.[0];
    return version;
  } catch {
    return undefined;
  }
}

async function gitStatus(root: string, paths: readonly string[]): Promise<string | undefined> {
  try {
    const { stdout } = await git(root, ['status', '--porcelain', ...(paths.length === 0 ? [] : ['--', ...paths])], { timeout: GIT_TIMEOUT_MS });
    return stdout;
  } catch {
    // Not a repository, or git is not installed: no saved history to check against.
    return undefined;
  }
}

export function registerPackagesHandlers(host: Host, options: { readonly userData: () => string }): void {
  const service = new PackagesService({
    run: (program, args, cwd, onLog, runOptions) => {
      // The package manager is a Node shim; a GUI launch has no PATH for it until this runs.
      ensureToolPath();
      return runCreateCommand(program, args, cwd, onLog, runOptions);
    },
    cli: (bin, args) => nodeCliCommand(bin, args),
    fetch: safeFetch,
    memory: fileMemory(path.join(options.userData(), 'packages')),
    textPort: (root) => desktopTextPort(root, host),
    nodeVersion: async () => {
      const node = resolveNodeBin();
      return node === undefined ? undefined : toolVersion(node, path.dirname(node));
    },
    managerVersion: async (manager) => {
      ensureToolPath();
      return toolVersion(manager, options.userData());
    },
    history: {
      packageFiles: async (root, files): Promise<PackageFilesState> => {
        const status = await gitStatus(root, files);
        if (status === undefined) {
          return 'no-history';
        }
        return status.trim().length === 0 ? 'clean' : 'changed';
      },
      unsaved: async (root) => {
        const status = await gitStatus(root, []);
        return status === undefined ? undefined : status.trim().length > 0;
      },
      // Through the app's own commit path, with the person's own git identity; never a push, never an amend.
      savePoint: async (root, message) => {
        await commit(git, { projectPath: root, message });
      },
    },
    restartPreview: requestPreviewRestart,
    now: Date.now,
    homePath: undefined,
  });
  // The canonical project, checked to be the one the app has open.
  const root = (projectPath: string): string => {
    const canonical = fs.realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    assert(path.isAbsolute(canonical), 'A project root is absolute');
    return canonical;
  };
  host.ipcMain.handle('packages:read', (_event, input) => service.read(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('packages:consent', (_event, input) => service.consent(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('packages:check', (_event, input) => service.check(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('packages:search', (_event, input) => service.search(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('packages:details', (_event, input) => service.details(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('packages:flags', (_event, input) => service.flags(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('packages:plan', (_event, input) => service.plan(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('packages:start', (_event, input) => service.start(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('packages:job', (_event, input) => service.job(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('packages:cancel', (_event, input) => service.cancel(root(input.projectPath), DESKTOP_CALLER));
}
