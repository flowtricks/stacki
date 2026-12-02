// The channels that trace a settings screen's setting to its source on Desktop: where astro.config writes it, the
// names that lead to its value, and a change of the one literal found there. The work is
// electron/project/settingTrace/; this resolves the open project and gives the service Desktop's ways to read
// (bounded, inside the project) and to write text (the document actors, the one writer of project text, through
// the same port Site settings uses). Desktop does not enforce project roles (electron/handlers/roleAccess.ts):
// the person owns the files, so their calls carry every permission, and the screens decide what a role is offered.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import type { DocumentActors } from '../documents/documentActors';
import { projectTraceFiles, SettingTraceService } from '../project/settingTrace/settingTraceService';
import type { MainHost } from './mainHost';
import { desktopTextPort } from './siteSettingsHandlers';

type Host = Pick<MainHost, 'ipcMain' | 'assertInProject' | 'noteAppWrite'> & { readonly documents: Pick<DocumentActors, 'writeText' | 'create'> };

const DESKTOP_CALLER = { code: true } as const;

export function registerSettingTraceHandlers(host: Host): void {
  const service = new SettingTraceService({ port: (root) => desktopTextPort(root, host), files: projectTraceFiles });
  // The canonical project, checked to be the one the app has open.
  const root = (projectPath: string): string => {
    const canonical = fs.realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    assert(path.isAbsolute(canonical), 'A project root is absolute');
    return canonical;
  };
  host.ipcMain.handle('trace:read', (_event, input) => service.trace(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('trace:preview', (_event, input) => service.preview(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('trace:change', (_event, input) => service.change(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('trace:revert', (_event, input) => service.revert(root(input.projectPath), input.request, DESKTOP_CALLER));
}
