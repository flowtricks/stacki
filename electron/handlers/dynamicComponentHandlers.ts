// Which component each loop item's dynamic tag renders on the open page, and the
// props each passes (shared/page/dynamicComponents.ts). Read from the editor's
// live text of the page, so an edit not yet saved is what is read; the modules
// it imports are read from disk, inside the project only. Nothing is run.

import * as path from 'path';
import { projectModuleHost } from '../properties/dynamicComponents/moduleHost';
import { readDynamicTags } from '../properties/dynamicComponents/pageDynamicTags';
import type { MainHost } from './mainHost';

export function registerDynamicComponentHandlers({ ipcMain, assertInProject }: Pick<MainHost, 'ipcMain' | 'assertInProject'>): void {
  ipcMain.handle('page:dynamicComponents', async (_event, { projectPath, pagePath, source }) => {
    const file = assertInProject(path.resolve(pagePath));
    return readDynamicTags({ source, file, host: projectModuleHost(projectPath) });
  });
}
