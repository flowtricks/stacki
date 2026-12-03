// The Site settings and Redirects screens' channels on Desktop. The work is electron/project/siteSettings/ and
// electron/project/redirects/; this resolves the open project and gives both services Desktop's way to write
// text: through the document actors, the one writer of project text (a change, or a new `_redirects`), and
// removal of a file only while it holds what the step wrote (undoing a new `_redirects`). Desktop does not
// enforce project roles (electron/handlers/roleAccess.ts): the person owns the files, so their calls carry every
// permission, and the screens decide what a previewed role is offered.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import { err, ok } from '../../shared/core/result';
import { digestOf } from '../documents/atomicWrite';
import type { DocumentActors } from '../documents/documentActors';
import { readEditableText, removeProjectText, type TextReads } from '../project/changeSteps/textFiles';
import type { TextFilePort } from '../project/changeSteps/textSteps';
import { RedirectsService } from '../project/redirects/redirectsService';
import { projectPath } from '../project/seo/seoFiles';
import { SiteSettingsService } from '../project/siteSettings/siteSettingsService';
import type { MainHost } from './mainHost';

type Host = Pick<MainHost, 'ipcMain' | 'assertInProject' | 'noteAppWrite'> & { readonly documents: Pick<DocumentActors, 'writeText' | 'create'> };

const DESKTOP_CALLER = { siteSettings: true, code: true } as const;

export function desktopTextPort(root: string, host: Pick<Host, 'documents' | 'noteAppWrite'>, options: TextReads = { reads: 'bounded' }): TextFilePort {
  const absoluteOf = (file: string): string | undefined => projectPath(root, file);
  return {
    readText: (file) => readEditableText(root, file, options),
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
    createText: (file, text) => {
      const absolute = absoluteOf(file);
      if (absolute === undefined) {
        return err('filesystem');
      }
      try {
        fs.mkdirSync(path.dirname(absolute), { recursive: true });
      } catch {
        return err('filesystem');
      }
      // The folder may have been made through a link since the path was checked.
      if (absoluteOf(file) === undefined) {
        return err('filesystem');
      }
      const created = host.documents.create(absolute, text);
      if (!created.ok) {
        return err(created.error.code === 'exists' ? 'exists' : 'filesystem');
      }
      host.noteAppWrite(absolute);
      return ok(undefined);
    },
    removeText: (file, text) => {
      const removed = removeProjectText(root, file, text);
      if (removed.ok) {
        host.noteAppWrite(path.join(root, ...file.split('/')));
      }
      return removed;
    },
  };
}

export function registerSiteSettingsHandlers(host: Host): void {
  const port = (root: string): TextFilePort => desktopTextPort(root, host);
  const site = new SiteSettingsService({ port });
  // A person's redirects are read whole, however long (AGENTS.md: never cap user content).
  const redirects = new RedirectsService({ port: (projectRoot: string): TextFilePort => desktopTextPort(projectRoot, host, { reads: 'whole' }) });
  // The canonical project, checked to be the one the app has open.
  const root = (projectPath: string): string => {
    const canonical = fs.realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    assert(path.isAbsolute(canonical), 'A project root is absolute');
    return canonical;
  };
  host.ipcMain.handle('site:read', (_event, input) => site.read(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('site:preview', (_event, input) => site.preview(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('site:change', (_event, input) => site.change(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('site:revert', (_event, input) => site.revert(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('site:readSource', (_event, input) => site.readSource(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('site:saveSource', (_event, input) => site.saveSource(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('redirects:read', (_event, input) => redirects.read(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('redirects:preview', (_event, input) => redirects.preview(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('redirects:change', (_event, input) => redirects.change(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('redirects:revert', (_event, input) => redirects.revert(root(input.projectPath), input.request, DESKTOP_CALLER));
  host.ipcMain.handle('redirects:readSource', (_event, input) => redirects.readSource(root(input.projectPath), DESKTOP_CALLER));
  host.ipcMain.handle('redirects:saveSource', (_event, input) => redirects.saveSource(root(input.projectPath), input.request, DESKTOP_CALLER));
}
