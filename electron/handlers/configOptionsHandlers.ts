// The Config screen's channels on Desktop. The work is electron/project/configOptions/; this resolves the open
// project and gives the service Desktop's way to write text (the same port Site settings uses: the document
// actors, the one writer of project text). Desktop does not enforce project roles (electron/handlers/roleAccess.ts):
// the person owns the files, so their calls carry every permission, and the screen decides what a previewed role
// is offered.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import type { TextFilePort } from '../project/changeSteps/textSteps';
import { ConfigOptionsService } from '../project/configOptions/configOptionsService';
import type { MainHost } from './mainHost';
import { desktopTextPort } from './siteSettingsHandlers';
import type { DocumentActors } from '../documents/documentActors';

type Host = Pick<MainHost, 'ipcMain' | 'assertInProject' | 'noteAppWrite'> & { readonly documents: Pick<DocumentActors, 'writeText' | 'create'> };

const DESKTOP_CALLER = { config: true, code: true } as const;

export function registerConfigOptionsHandlers(host: Host): void {
  const port = (root: string): TextFilePort => desktopTextPort(root, host);
  const service = new ConfigOptionsService({ port });
  // The canonical project, checked to be the one the app has open.
  const root = (projectPath: string): string => {
    const canonical = fs.realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    assert(path.isAbsolute(canonical), 'A project root is absolute');
    return canonical;
  };
  host.ipcMain.handle('config:read', (_event, input) => service.read(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('config:preview', (_event, input) => service.preview(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('config:change', (_event, input) => service.change(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('config:revert', (_event, input) => service.revert(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('config:readSource', (_event, input) => service.readSource(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('config:saveSource', (_event, input) => service.saveSource(root(input.projectPath), input.request, DESKTOP_CALLER));
}
