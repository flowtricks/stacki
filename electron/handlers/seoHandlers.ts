// The robots.txt and sitemap editors' channels on Desktop. The work is electron/project/seo/seoService.ts;
// this resolves the open project and gives the service Desktop's way of writing and installing. Desktop does
// not enforce project roles (electron/handlers/roleAccess.ts): the person owns the files, so their calls have
// code permission here, and the screens decide what a previewed role is offered.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import { ensureToolPath } from '../lib/nodeTools';
import { writeProjectFile } from '../project/seo/seoFiles';
import { installPackage } from '../project/seo/seoInstall';
import { projectFilePort, SeoService } from '../project/seo/seoService';
import { runCreateCommand } from '../project/starter';
import type { MainHost } from './mainHost';

type Host = Pick<MainHost, 'ipcMain' | 'assertInProject' | 'noteAppWrite'>;

const DESKTOP_CALLER = { code: true } as const;

export function registerSeoHandlers(host: Host): void {
  const service = new SeoService({
    canSave: () => true,
    port: (root) => ({
      read: projectFilePort(root).read,
      write: (file, text) => {
        writeProjectFile(root, file, text);
        host.noteAppWrite(path.join(root, ...file.split('/')));
        return Promise.resolve();
      },
    }),
    // The one safe installer the Packages screen uses too: scripts blocked, everything put back on failure.
    install: (root, name) =>
      installPackage(root, name, (program, args, cwd, onLog, options) => {
        // The package manager is a Node shim; a GUI launch has no PATH for it until this runs.
        ensureToolPath();
        return runCreateCommand(program, args, cwd, onLog, options);
      }),
  });
  // The canonical project, checked to be the one the app has open.
  const root = (projectPath: string): string => {
    const canonical = fs.realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    assert(path.isAbsolute(canonical), 'A project root is absolute');
    return canonical;
  };
  host.ipcMain.handle('seo:read', (_event, input) => service.read(root(input.projectPath), input.request));
  host.ipcMain.handle('seo:change', (_event, input) => service.change(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('seo:setUp', (_event, input) => service.setUp(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('seo:revert', (_event, input) => service.revert(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('seo:readSource', (_event, input) => service.readSource(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('seo:saveSource', (_event, input) => service.saveSource(root(input.projectPath), input.request, DESKTOP_CALLER));
}
