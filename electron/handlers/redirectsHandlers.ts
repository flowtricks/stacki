// The Redirects screen's channels on Desktop. The work is electron/project/redirects/; this resolves the open
// project and gives the service Desktop's way to write text (desktopTextPort.ts). Desktop does not enforce project
// roles (electron/handlers/roleAccess.ts): the person owns the files, so their calls carry every permission, and
// the screen decides what a previewed role is offered.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import type { TextFilePort } from '../project/changeSteps/textSteps';
import { RedirectsService } from '../project/redirects/redirectsService';
import { desktopTextPort, type TextPortHost } from './desktopTextPort';
import type { MainHost } from './mainHost';

type Host = Pick<MainHost, 'ipcMain' | 'assertInProject'> & TextPortHost;

const DESKTOP_CALLER = { siteSettings: true, code: true } as const;

export function registerRedirectsHandlers(host: Host): void {
  // A person's redirects are read whole, however long (AGENTS.md: never cap user content).
  const port = (root: string): TextFilePort => desktopTextPort(root, host, { reads: 'whole' });
  const redirects = new RedirectsService({ port });
  // The canonical project, checked to be the one the app has open.
  const root = (projectPath: string): string => {
    const canonical = fs.realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    assert(path.isAbsolute(canonical), 'A project root is absolute');
    return canonical;
  };
  host.ipcMain.handle('redirects:read', (_event, input) => redirects.read(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('redirects:preview', (_event, input) => redirects.preview(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('redirects:change', (_event, input) => redirects.change(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('redirects:revert', (_event, input) => redirects.revert(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('redirects:readSource', (_event, input) => redirects.readSource(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('redirects:saveSource', (_event, input) => redirects.saveSource(root(input.projectPath), input.request, DESKTOP_CALLER));
}
