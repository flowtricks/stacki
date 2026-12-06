// Which component each loop item's dynamic tag renders on the open page, and the
// props each passes (shared/page/dynamicComponents.ts). Read from the editor's
// live text of the page, so an edit not yet saved is what is read; the modules
// it imports are read from disk, inside the project only. Nothing is run.
//
// A page that lists a content collection (`getCollection("sections")`) is read
// with the collection's entries as the CMS panel lists them
// (electron/content/contentEntries.ts), and a component with the props its
// instance is given (`astroProps`, sent by the editor), so a loop over either
// resolves per item like a loop over a JSON import.

import * as path from 'path';
import { listEntriesSliced } from '../content/contentEntries';
import { projectModuleHost } from '../properties/dynamicComponents/moduleHost';
import { readDynamicTags } from '../properties/dynamicComponents/pageDynamicTags';
import { toData } from '../properties/dynamicComponents/staticReader';
import type { CollectionEntryRead } from '../properties/dynamicComponents/staticValue';
import { collectionOf } from './cmsFiles';
import type { MainHost } from './mainHost';

// `getCollection("name")`, `getEntry("name", …)`: the collections a page names by a literal.
const NAMED_COLLECTION = /\b(?:getCollection|getEntry)\s*\(\s*(['"`])([^'"`\n]+)\1/g;

export function registerDynamicComponentHandlers({ ipcMain, assertInProject }: Pick<MainHost, 'ipcMain' | 'assertInProject'>): void {
  ipcMain.handle('page:dynamicComponents', async (_event, { projectPath, pagePath, source, astroProps }) => {
    const file = assertInProject(path.resolve(pagePath));
    const collections = await readNamedCollections(projectPath, source);
    return readDynamicTags({ source, file, host: projectModuleHost(projectPath), context: { collections, astroProps } });
  });
}

async function readNamedCollections(projectPath: string, source: string): Promise<ReadonlyMap<string, readonly CollectionEntryRead[]>> {
  const names = new Set([...source.matchAll(NAMED_COLLECTION)].map((match) => match[2] ?? '').filter((name) => name !== ''));
  const collections = new Map<string, readonly CollectionEntryRead[]>();
  for (const name of names) {
    try {
      const { collection } = await collectionOf(projectPath, name);
      const listed = await listEntriesSliced(projectPath, collection);
      collections.set(
        name,
        listed.entries.map((entry) => ({ id: entry.id, file: entry.file, locator: entry.locator, data: toData(entry.data), body: entry.body })),
      );
    } catch {
      // A collection the CMS cannot list stays unknown: its loop's items are shown as the tag, as before.
    }
  }
  return collections;
}
