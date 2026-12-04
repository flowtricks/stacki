// Desktop's answer to "where is this bound value kept, and open it there"
// (src/features/props/dataHome/). The resolver reads the project's modules
// through the same bridge the code panel opens imported symbols with
// (src:readSymbol, src:resolvePath: in-project, alias-aware, never run); the
// content collections and CMS connections come from the CMS panel's own reads.
// Opening is a plan (dataHomeRoute.ts) turned into the app's panel state, and a
// quiet toast offers the way back to the prop.
//
// It also registers the Frontmatter opener (frontmatterVariable.ts): select the
// page's Frontmatter row in the Navigator and show the Settings panel.

import { useEffect, useMemo, useRef } from 'react';
import { readSymbol, resolvePath } from '../../ipc/bridge';
import { remoteCollections } from '../../ipc/remoteSource';
import { listCmsConnections } from '../../ipc/cmsConnectionsBridge';
import { cmsCache, keptCmsConnections, readCmsCatalog } from '../../features/cms/cmsCatalog';
import { ASTRO_CONTENT_ID, ASTRO_CONTENT_SOURCE } from '../../../shared/properties/astroContent';
import type { CmsConnection } from '../../../shared/properties/cmsConnections';
import { resolveDataHome } from '../../editor/dataHome/resolveDataHome';
import type { KnownCollections, ModuleReader } from '../../editor/dataHome/dataHomeTypes';
import { isProjectFile } from '../../editor/dataHome/dataHomePaths';
import type { DataHomeHost, OpenableDataHome } from '../../features/props/dataHome/dataHomeHost';
import { dataHomeRoute, type DataFileCatalog, type DataHomeRoute } from '../../features/props/dataHome/dataHomeRoute';
import { dataHomePlace } from '../../features/props/dataHome/dataHomeOffer';
import { openFrontmatterVariable, registerFrontmatterVariableOpener } from '../../features/props/frontmatterVariable';
import { dismissErrorToast, reportActionToast } from '../../ui/errorNotices';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { assert } from '../../../shared/core/assert';
import type { AppView } from '../App';

// How long the "Opened … / Back" toast stays: long enough to decide, short enough not to linger over the next task.
const BACK_TOAST_MS = 8000;

/** The host for the open file, or undefined with no project or file open. */
export function useDesktopDataHomes(app: AppView): DataHomeHost | undefined {
  const translate = useTranslate();
  const appRef = useRef(app);
  appRef.current = app;
  const projectPath = app.project?.path;
  const absolute = app.editStack[app.editStack.length - 1]?.path || app.currentPage?.path;
  const file = projectPath === undefined || absolute === undefined ? undefined : projectRelative(projectPath, absolute);
  useFrontmatterOpener(appRef);
  return useMemo(() => {
    if (projectPath === undefined || file === undefined) {
      return undefined;
    }
    const reader = desktopReader(projectPath);
    return {
      file,
      resolve: async (request) => {
        const [collections, connections] = await Promise.all([knownCollections(projectPath), savedConnections(projectPath)]);
        return resolveDataHome({ ...request, file, collections, connections: connections.map(({ id, kind }) => ({ id, kind })) }, reader);
      },
      open: (home, name) => {
        // Where the person was, read before anything moves.
        const left: Place = { tab: appRef.current.leftTab, selectedId: appRef.current.selectedId };
        void openDataHome(appRef.current, projectPath, home).then((opened) => {
          if (opened) {
            offerBack(appRef, left, translate('props.dataHome.opened', { name, place: dataHomePlace(home, translate) }), translate('props.dataHome.back'));
          }
        }, appRef.current.reportFailure);
      },
    };
  }, [projectPath, file, translate]);
}

function projectRelative(projectPath: string, absolute: string): string | undefined {
  const prefix = projectPath.endsWith('/') ? projectPath : `${projectPath}/`;
  if (!absolute.startsWith(prefix)) {
    return undefined;
  }
  const rel = absolute.slice(prefix.length);
  return isProjectFile(rel) ? rel : undefined;
}

// The bridge's readers, as the resolver asks for them: project-relative in, project-relative out.
function desktopReader(projectPath: string): ModuleReader {
  return {
    read: async (fromFile, spec) => {
      const result = await readSymbol(projectPath, `${projectPath}/${fromFile}`, spec, '');
      if (result.ok) {
        return { kind: 'read', file: result.rel.replace(/\\/g, '/'), text: result.text };
      }
      return result.reason === 'too-large' ? { kind: 'too-large' } : { kind: 'missing' };
    },
    locate: async (fromFile, spec) => {
      const result = await resolvePath(projectPath, `${projectPath}/${fromFile}`, spec);
      return result.ok ? { kind: 'found', file: result.rel } : { kind: 'missing' };
    },
  };
}

async function knownCollections(projectPath: string): Promise<KnownCollections> {
  const result = await remoteCollections(projectPath, ASTRO_CONTENT_ID).catch(() => undefined);
  if (result === undefined || !result.ok) {
    return { kind: 'unknown' };
  }
  return { kind: 'known', list: result.value.map((entry) => ({ name: entry.name, sourceKind: entry.sourceKind })) };
}

async function savedConnections(projectPath: string): Promise<readonly CmsConnection[]> {
  const kept = keptCmsConnections.get(projectPath);
  if (kept?.kind === 'ready') {
    return kept.value;
  }
  const list = await listCmsConnections(projectPath).catch(() => undefined);
  return list?.connections ?? [];
}

async function dataFileCatalog(projectPath: string): Promise<DataFileCatalog | undefined> {
  const cached = cmsCache.get(projectPath);
  const catalog = cached?.kind === 'ready' ? cached.value : await readCmsCatalog(projectPath).then((result) => (result.ok ? result.value : undefined));
  return catalog === undefined ? undefined : { rels: new Set(catalog.files.map((entry) => entry.rel)) };
}

// The plan, turned into the app's panels. False when the destination is gone (a connection removed since).
async function openDataHome(app: AppView, projectPath: string, home: OpenableDataHome): Promise<boolean> {
  const route: DataHomeRoute = dataHomeRoute(home, home.kind === 'data-file' ? await dataFileCatalog(projectPath) : undefined);
  switch (route.kind) {
    case 'frontmatter':
      return openFrontmatterVariable(route.name);
    case 'content-collection':
      showCms(app);
      app.setCmsRemote({ connection: ASTRO_CONTENT_SOURCE, collection: route.collection, item: undefined });
      return true;
    case 'connected-cms': {
      const connection = (await savedConnections(projectPath)).find((entry) => entry.id === route.connectionId);
      if (connection === undefined) {
        return false;
      }
      showCms(app);
      app.setCmsRemote({ connection, collection: route.collection, item: undefined });
      return true;
    }
    case 'cms-data-file':
      showCms(app);
      app.setCmsRel(route.rel);
      return true;
    case 'cms-file-fields':
      showCms(app);
      app.setCmsFileSettings({ fileRel: route.fileRel, label: route.label });
      return true;
    case 'project-file':
      await app.openProjectFile(route.file);
      return true;
    default: {
      const exhaustive: never = route;
      return exhaustive;
    }
  }
}

// The CMS panel with nothing else open in its main view, as choosing a row in it leaves it.
export function showCms(app: AppView): void {
  app.setCmsRel(undefined);
  app.setContentName(undefined);
  app.setCmsRemote(undefined);
  app.setCmsSettings(false);
  app.setCmsFileSettings(undefined);
  app.setLeftTab('cms');
}

// A toast that takes the person back to the panel and the selection they left, and then gets out of the way.
interface Place {
  readonly tab: AppView['leftTab'];
  readonly selectedId: AppView['selectedId'];
}

function offerBack(appRef: { readonly current: AppView }, left: Place, message: string, label: string): void {
  const id = reportActionToast(message, 'info', [
    {
      label,
      run: () => {
        appRef.current.setLeftTab(left.tab);
        appRef.current.setSelectedId(left.selectedId);
      },
    },
  ]);
  if (id !== undefined) {
    window.setTimeout(() => dismissErrorToast(id), BACK_TOAST_MS);
  }
}

// The default way to the Frontmatter settings: its row in the Navigator, with the Settings panel showing.
function useFrontmatterOpener(appRef: { readonly current: AppView }): void {
  useEffect(
    () =>
      registerFrontmatterVariableOpener((name) => {
        const app = appRef.current;
        assert(name.length > 0, 'The Frontmatter opener: a variable name');
        if (app.project === undefined || app.model === undefined) {
          return false;
        }
        app.setLeftTab('navigator');
        app.setRightTab('settings');
        app.setSelectedId('frontmatter');
        return true;
      }),
    [appRef],
  );
}
