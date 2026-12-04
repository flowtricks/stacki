// The Fonts screen's channels on Desktop. The work is electron/project/fonts/fontService.ts; this resolves the
// open project and gives the service Desktop's way to write: text (astro.config, a head component) through the
// document actors, the one writer of project text, and new font files (binary, never a document) by exclusive
// creation, which never overwrites. Desktop does not enforce project roles (electron/handlers/roleAccess.ts): the person owns the
// files, so their calls carry every permission, and the screen decides what a previewed role is offered.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import { err, ok } from '../../shared/core/result';
import { digestOf } from '../documents/atomicWrite';
import type { DocumentActors } from '../documents/documentActors';
import { createProjectFile, readProjectText, removeProjectFile, writeExclusive } from '../project/fonts/fontFiles';
import { FontService, type FontServices } from '../project/fonts/fontService';
import type { FontFilePort } from '../project/fonts/fontStore';
import { projectPath } from '../project/seo/seoFiles';
import { translateMain } from '../lib/mainLocale';
import type { MainHost } from './mainHost';

type Host = Pick<MainHost, 'ipcMain' | 'assertInProject' | 'noteAppWrite' | 'showOpenDialog'> & { readonly documents: Pick<DocumentActors, 'writeText'> };

const DESKTOP_CALLER = { fonts: true, code: true, assets: true } as const;

export function desktopFontPort(root: string, host: Pick<Host, 'documents' | 'noteAppWrite'>): FontFilePort {
  const absoluteOf = (file: string): string | undefined => projectPath(root, file);
  return {
    readText: (file) => readProjectText(root, file),
    writeText: (file, before, after) => {
      const absolute = absoluteOf(file);
      if (absolute === undefined) {
        return err('filesystem');
      }
      const report = host.documents.writeText(absolute, after, digestOf(before));
      if (report.tag !== 'applied') {
        return err(report.tag === 'rejected' && report.reason === 'write-failed' ? 'filesystem' : 'changed');
      }
      host.noteAppWrite(absolute);
      return ok(undefined);
    },
    createFile: (file, bytes) => {
      const created = createProjectFile(root, file, bytes, writeExclusive);
      if (created.ok) {
        host.noteAppWrite(path.join(root, ...file.split('/')));
      }
      return created;
    },
    removeFile: (file, digest) => {
      const removed = removeProjectFile(root, file, digest);
      if (removed.ok) {
        host.noteAppWrite(path.join(root, ...file.split('/')));
      }
      return removed;
    },
  };
}

export function registerFontHandlers(host: Host, services: FontServices): void {
  const service = new FontService({ ...services, port: (root) => desktopFontPort(root, host) });
  // The canonical project, checked to be the one the app has open.
  const root = (projectPath: string): string => {
    const canonical = fs.realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    assert(path.isAbsolute(canonical), 'A project root is absolute');
    return canonical;
  };
  host.ipcMain.handle('fonts:read', (_event, input) => service.read(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('fonts:inspect', (_event, input) => service.inspect(root(input.projectPath), input.request, DESKTOP_CALLER));
  // The system file picker, limited to the four font formats; what it returns is checked like a drop.
  host.ipcMain.handle('fonts:choose', async (_event, input) => {
    const projectRoot = root(input.projectPath);
    const chosen = await host.showOpenDialog({
      title: translateMain('dialog.open.fonts.title'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: translateMain('dialog.open.fonts.filter'), extensions: ['woff2', 'woff', 'ttf', 'otf'] }],
    });
    if (chosen.canceled || chosen.filePaths.length === 0) {
      return ok({ files: [] });
    }
    return service.inspect(projectRoot, { paths: chosen.filePaths, projectFiles: [] }, DESKTOP_CALLER);
  });
  host.ipcMain.handle('fonts:preview', (_event, input) => service.preview(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('fonts:setUp', (_event, input) => service.setUp(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('fonts:revert', (_event, input) => service.revert(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('fonts:previewChange', (_event, input) => service.previewChange(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('fonts:change', (_event, input) => service.change(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('fonts:recover', (_event, input) => service.recover(root(input.projectPath), input.request, DESKTOP_CALLER));
  // Online search and previews contact only the provider asked for (fontCatalog.ts, CATALOG_HOSTS); the project
  // path only checks the call comes from the open project.
  host.ipcMain.handle('fonts:catalog', (_event, input) => {
    root(input.projectPath);
    return service.catalog(input.request, DESKTOP_CALLER);
  });
  host.ipcMain.handle('fonts:packageFonts', (_event, input) => service.packageFonts(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('fonts:onlinePreview', (_event, input) => {
    root(input.projectPath);
    return service.onlinePreview(input.request, DESKTOP_CALLER);
  });
  host.ipcMain.handle('fonts:capabilities', (_event, input) => service.capabilities(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('fonts:sample', (_event, input) => service.sample(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('fonts:fileSample', (_event, input) => service.fileSample(root(input.projectPath), input.request, DESKTOP_CALLER));
}
