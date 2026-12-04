// Studio's answer to "where is this bound value kept, and open it there"
// (vendor src/features/props/dataHome/), the counterpart of Desktop's
// desktopDataHomes.ts. Modules are read through the server's import-source
// route (importSource.ts: under src/, resolved as the bundle does, never run);
// the content collections and CMS connections through the same clients the
// Collections panel uses. Studio has the Collections panel's tables and
// connected CMSs, so those open there; it has no Frontmatter settings opener
// and no data-file fields view, so a frontmatter literal and a data module's
// single values stay on the code row, as before.

import { useMemo } from 'react';
import { askImportSource } from './bindContext';
import { remoteCollections } from '../../../vendor/stacki/src/ipc/remoteSource';
import { listCmsConnections } from '../../../vendor/stacki/src/ipc/cmsConnectionsBridge';
import { readCmsCatalog } from '../../../vendor/stacki/src/features/cms/cmsCatalog';
import { ASTRO_CONTENT_ID, ASTRO_CONTENT_SOURCE } from '../../../vendor/stacki/shared/properties/astroContent';
import { resolveDataHome } from '../../../vendor/stacki/src/editor/dataHome/resolveDataHome';
import { isProjectFile } from '../../../vendor/stacki/src/editor/dataHome/dataHomePaths';
import type { DataHome, KnownCollections, ModuleReader } from '../../../vendor/stacki/src/editor/dataHome/dataHomeTypes';
import type { DataHomeHost, OpenableDataHome } from '../../../vendor/stacki/src/features/props/dataHome/dataHomeHost';
import { dataHomeRoute, type DataFileCatalog } from '../../../vendor/stacki/src/features/props/dataHome/dataHomeRoute';
import type { CmsSelection } from '../cms/CmsWorkspace';
import type { Panel } from '../../app/EditorRail';

// The project path Studio's clients take: the server knows its one project.
const STUDIO_PROJECT = 'studio';

export interface StudioDataHomeView {
  readonly setCms: (selection: CmsSelection | undefined) => void;
  readonly setPanel: (panel: Panel | undefined) => void;
}

/** Opens the Collections panel on a project content collection, at one entry when `entry` names it (the Frontmatter manager's query rows). */
export function collectionOpener(view: StudioDataHomeView): (collection: string, entry: string | undefined) => void {
  return (collection, entry) => {
    // The entry's id stands in for its title until the panel reads the entry itself.
    view.setCms({
      kind: 'remote',
      selection: { connection: ASTRO_CONTENT_SOURCE, collection, item: entry === undefined ? undefined : { id: entry, title: entry } },
    });
    view.setPanel('collections');
  };
}

/** The host for the open file, or undefined for a file outside the project. */
export function useStudioDataHomes(file: string, view: StudioDataHomeView): DataHomeHost | undefined {
  const { setCms, setPanel } = view;
  return useMemo(() => {
    if (!isProjectFile(file)) {
      return undefined;
    }
    return {
      file,
      resolve: async (request) => {
        const [collections, list] = await Promise.all([knownCollections(), listCmsConnections(STUDIO_PROJECT).catch(() => undefined)]);
        const connections = (list?.connections ?? []).map(({ id, kind }) => ({ id, kind }));
        return studioReachable(await resolveDataHome({ ...request, file, collections, connections }, studioReader));
      },
      open: (home) => {
        void openInStudio(home, setCms, setPanel);
      },
    };
  }, [file, setCms, setPanel]);
}

const studioReader: ModuleReader = {
  read: async (fromFile, spec) => {
    const answer = await askImportSource(fromFile, spec);
    return answer === undefined ? { kind: 'missing' } : { kind: 'read', file: answer.file, text: answer.text };
  },
  locate: async (fromFile, spec) => {
    const answer = await askImportSource(fromFile, spec);
    return answer === undefined ? { kind: 'missing' } : { kind: 'found', file: answer.file };
  },
};

async function knownCollections(): Promise<KnownCollections> {
  const result = await remoteCollections(STUDIO_PROJECT, ASTRO_CONTENT_ID).catch(() => undefined);
  if (result === undefined || !result.ok) {
    return { kind: 'unknown' };
  }
  return { kind: 'known', list: result.value.map((entry) => ({ name: entry.name, sourceKind: entry.sourceKind })) };
}

async function dataFileCatalog(): Promise<DataFileCatalog | undefined> {
  const result = await readCmsCatalog(STUDIO_PROJECT).catch(() => undefined);
  return result?.ok === true ? { rels: new Set(result.value.files.map((entry) => entry.rel)) } : undefined;
}

// What Studio cannot open stays on the code row: the Edit row never offers a place that does nothing.
async function studioReachable(home: DataHome): Promise<DataHome> {
  switch (home.kind) {
    case 'frontmatter-variable':
    case 'content-collection':
    case 'remote-source':
    case 'cms':
    case 'code-only':
      return home;
    case 'data-file': {
      const route = dataHomeRoute(home, await dataFileCatalog());
      return route.kind === 'cms-data-file' ? home : { kind: 'code-only', file: home.file, reason: home.reason };
    }
    default: {
      const exhaustive: never = home;
      return exhaustive;
    }
  }
}

async function openInStudio(home: OpenableDataHome, setCms: StudioDataHomeView['setCms'], setPanel: StudioDataHomeView['setPanel']): Promise<void> {
  const route = dataHomeRoute(home, home.kind === 'data-file' ? await dataFileCatalog() : undefined);
  switch (route.kind) {
    case 'content-collection':
      setCms({ kind: 'remote', selection: { connection: ASTRO_CONTENT_SOURCE, collection: route.collection, item: undefined } });
      setPanel('collections');
      return;
    case 'connected-cms': {
      const list = await listCmsConnections(STUDIO_PROJECT).catch(() => undefined);
      const connection = list?.connections.find((entry) => entry.id === route.connectionId);
      if (connection !== undefined) {
        setCms({ kind: 'remote', selection: { connection, collection: route.collection, item: undefined } });
        setPanel('collections');
      }
      return;
    }
    case 'cms-data-file':
      setCms({ kind: 'data', rel: route.rel, settings: false });
      setPanel('collections');
      return;
    // Not offered in Studio (studioReachable, and no Frontmatter opener is registered here).
    case 'cms-file-fields':
    case 'project-file':
    case 'frontmatter':
      return;
    default: {
      const exhaustive: never = route;
      return exhaustive;
    }
  }
}
