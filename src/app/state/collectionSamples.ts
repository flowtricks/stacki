// The project's collections, and the entries the binding picker reads their fields from, kept current while the
// project is open: a collection, a field or an entry added in the CMS, by an agent or in an editor shows without a
// reload, in a picker that is already open too.
//
// Two notices say that something changed, and both are needed:
//   - `cms:changed`: a file was written. The list of collections, read from the project's own config, is read again.
//   - `dev:contentChange`: the dev server has the new content in place. It syncs some time after the write and answers
//     with the old entry until then, so the entries shown are read again on this one. They are asked on the first as
//     well: an empty collection's question is what has the server sync (electron/content/contentSyncs.ts).

import { useEffect, useRef } from 'react';
import { createCoalescedRun } from '../../lib/coalescedRun';
import { collectionsInScope, referencesInScope } from '../../editor/dataSuggest';
import { onCmsInventoryChanged, onDevContentChange, onDevRestart, readContentCollections, readSampleEntry } from '../../ipc/appBridge';
import type { useCoreState } from './appLifecycle';
import type { useRoutes } from './appShortcuts';
import { pickerCollection } from './pickerCollections';

export function useCollections(coreState: ReturnType<typeof useCoreState>): void {
  const { collectionSampler, project, setCollections } = coreState;
  const projectPath = project?.path;
  useEffect(() => {
    collectionSampler.reset();
  }, [projectPath, collectionSampler]);
  useEffect(() => {
    if (!projectPath) {
      return undefined;
    }
    let live = true;
    // One read at a time, and one after it for any number of changes meanwhile, so an older list never lands last.
    const list = createCoalescedRun(async () => {
      const collections = (await readContentCollections(projectPath)).map(pickerCollection);
      if (live) {
        setCollections(collections);
        collectionSampler.listed(collections);
      }
    });
    // A list that cannot be read (a config half typed) keeps the one shown.
    const read = (): void => void list.request().catch(() => undefined);
    read();
    const stop = onCmsInventoryChanged(read);
    return () => {
      live = false;
      stop();
    };
  }, [projectPath, collectionSampler, setCollections]);
}

/** Entries of the collections the open file reads, and the changes that make every entry shown worth reading again. */
export function useSampleEntries(coreState: ReturnType<typeof useCoreState>, routes: ReturnType<typeof useRoutes>): void {
  const { collectionSampler, currentPage, devStatus, devUrl, dynamicIndex, dynamicPaths, project, setContentChange } = coreState;
  const { pageFrontmatter } = routes;
  const projectPath = project?.path;
  // The newest change to the project's content the app heard of. The dev server syncs at most once for it.
  const changedAtMsRef = useRef(0);

  useEffect(() => {
    changedAtMsRef.current = Date.now();
    if (!devUrl || devStatus !== 'on') {
      return undefined;
    }
    collectionSampler.connect(({ name, id, index }) => readSampleEntry({ devUrl, name, id, index, changedAtMs: changedAtMsRef.current }));
    const stops = [
      onCmsInventoryChanged(() => {
        changedAtMsRef.current = Date.now();
        collectionSampler.contentChanged();
      }),
      onDevContentChange((change) => {
        setContentChange(change);
        collectionSampler.contentChanged();
      }),
      // A restarted server at the same address loaded its content afresh, and says nothing about it.
      typeof window.avb.onDevRestart === 'function'
        ? onDevRestart((notice) => (notice.kind === 'done' ? collectionSampler.contentChanged() : undefined))
        : () => undefined,
    ];
    return () => {
      collectionSampler.connect(undefined);
      for (const stop of stops) {
        stop();
      }
    };
  }, [collectionSampler, devUrl, devStatus, projectPath, setContentChange]);

  useEffect(() => {
    const frontmatter = pageFrontmatter ?? '';
    // The entry on the canvas, which is what a reference in this file resolves
    // AGAINST — this post's author, not the collection's first.
    const props = currentPage?.kind === 'component' ? undefined : dynamicPaths[dynamicIndex]?.props || undefined;
    collectionSampler.inScope([
      ...collectionsInScope(frontmatter).map((name) => ({ key: name, name })),
      ...referencesInScope(frontmatter, props).map((reference) => ({ key: reference.key, name: reference.collection, id: reference.id })),
    ]);
  }, [collectionSampler, currentPage, dynamicIndex, dynamicPaths, pageFrontmatter, projectPath]);
}
