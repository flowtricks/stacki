// Desktop's host for the Frontmatter manager (src/features/props/frontmatter/managerHost.ts): the page's origin as
// the writer last read it, the one writer (useFrontmatterManagerEdits), and the openers and pickers Desktop has:
// the import resolver main uses, the Files panel for a file and its search, the Packages screen for a package.
import { parseExplorerPath } from '../../../shared/ipc/fileExplorer';
import { resolveAssetImport } from '../../ipc/assetBridge';
import { findFiles, readFile } from '../../features/files/filesBridge';
import { revealInFiles } from '../../features/files/fileEditorControl';
import type { FrontmatterManagerHost } from '../../features/props/frontmatter/managerHost';
import { requestSettingsSection } from '../../lib/settingsSections';
import type { ShellView } from '../App';
import { selectFromPanel } from './panelSelection';
import { showCms } from '../state/desktopDataHomes';
import { ASTRO_CONTENT_SOURCE } from '../../../shared/properties/astroContent';

/** Files a search for a picker lists at most. */
const FOUND_FILES_MAX = 500;

export function frontmatterManagerHost(app: ShellView): FrontmatterManagerHost | undefined {
  const state = app.pageState;
  if (!state?.editable) {
    return undefined;
  }
  const projectPath = app.project.path;
  const page = app.editStack[app.editStack.length - 1]?.path || app.currentPage?.path || undefined;
  const pagePath = page === undefined ? undefined : projectRelative(projectPath, page);
  return {
    file: state.origin,
    pagePath,
    components: app.scan.components,
    apply: app.applyFrontmatterOperation,
    resolve: page === undefined ? undefined : (spec) => resolvedPath(projectPath, page, spec),
    readText: (path) => textOf(projectPath, path),
    findFiles: (query) => foundFiles(projectPath, query),
    thumbnailPath: (path) => `${projectPath}/${path}`,
    openFile: (path, at) => {
      app.setLeftTab('files');
      revealInFiles(projectPath, parseExplorerPath(path), 'file', at);
    },
    openPackages: () => {
      // The Packages screen opens at its list; focusing one package arrives with the Packages redesign.
      requestSettingsSection('packages');
      app.setLeftTab('projectSettings');
    },
    selectNode: (nodeId) => selectFromPanel(app, nodeId),
    openCollection: (collection, entry) => {
      // The entry's id stands in for its title until the CMS panel reads the entry itself.
      showCms(app);
      app.setCmsRemote({ connection: ASTRO_CONTENT_SOURCE, collection, item: entry === undefined ? undefined : { id: entry, title: entry } });
    },
    openCode: (at) => {
      if (at === undefined) {
        app.openCodeWindow();
      } else {
        app.openCodeWindowAt('frontmatter', at.line, at.lineLast);
      }
    },
  };
}

function projectRelative(projectPath: string, path: string): string {
  const prefix = `${projectPath.replace(/\/+$/, '')}/`;
  return path.startsWith(prefix) ? path.slice(prefix.length) : path.replace(/^\/+/, '');
}

async function resolvedPath(projectPath: string, page: string, spec: string): Promise<string | undefined> {
  const result = await resolveAssetImport(projectPath, page, spec);
  return result.ok ? result.rel : undefined;
}

async function textOf(projectPath: string, path: string): Promise<string | undefined> {
  const read = await readFile(projectPath, parseExplorerPath(path));
  return read.ok && read.value.kind === 'text' ? read.value.text : undefined;
}

async function foundFiles(projectPath: string, query: string): Promise<readonly string[]> {
  const found = await findFiles(projectPath, query.trim() === '' ? 'src/' : query);
  if (!found.ok) {
    return [];
  }
  return found.value.matches
    .filter((match) => !match.folder)
    .map((match) => String(match.path))
    .slice(0, FOUND_FILES_MAX);
}
