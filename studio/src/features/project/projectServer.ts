import { projectPageFolders } from '../pages/pageFolders';
import { readWorkspaceId } from './projectIdentity';
import { projectPageTitles } from './projectPageTitles';
import { readProjectRenderingFrom } from './projectRendering';
import { ComponentAnalysis } from './componentAnalysis';
import { batchedRead } from '../../shared/batchedRead';
import { opendir, readFile, realpath, stat, mkdir, lstat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { record, sourcePath, filePath } from '../../shared/validation';
import { svgFilesAreComponents } from '../../../vendor/stacki/src/features/palette/svgFiles';
import { isDataFile, sourceBytesMax } from '../../shared/dataFileLimit';
import { dataFileTooLarge } from '../../shared/dataFileRefusal';
import { packageComponentFiles, readPackageSource, packageComponentImport } from '../../../vendor/stacki/electron/lib/componentSources';
import { componentSpecifier } from '../../../vendor/stacki/electron/properties/componentImports';
import { packageOf } from '../../../vendor/stacki/electron/lib/installedPackages';
import { readLengthUnit } from '../../../vendor/stacki/electron/project/lengthUnitMarkers';
import { readProjectFolders } from '../../../vendor/stacki/electron/lib/projectFolders';
import { withForwardedTypes } from './componentForwards';
import { componentGroup, configOf, folderHolding, foldersFor, isCustomized } from '../../../vendor/stacki/shared/properties/projectFolders';

export async function safePath(root: string, relative: string): Promise<string> {
  filePath(relative);
  return containedPath(root, relative);
}
async function containedPath(root: string, relative: string): Promise<string> {
  const absolute = path.resolve(root, relative);
  const canonicalRoot = await realpath(root);
  // Walk existing ancestors before creating anything. Reject symlinks rather than
  // allowing an uploaded/project-authored link to redirect a later write.
  let current = canonicalRoot;
  for (const segment of relative.split('/')) {
    current = path.join(current, segment);
    try {
      if ((await lstat(current)).isSymbolicLink()) {
        throw new Error('Symbolic links are not editable');
      }
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        break;
      }
      throw error;
    }
  }
  try {
    const actual = await realpath(absolute);
    if (!actual.startsWith(canonicalRoot + path.sep)) {
      throw new Error('Path is outside the project');
    }
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error;
    }
  }
  return absolute;
}
/** Whether Studio can open this file at all: every route refuses a path `filePath` refuses. */
export function supportedPath(relative: string): boolean {
  try {
    filePath(relative);
    return true;
  } catch {
    return false;
  }
}
/**
 * A path `walk` lists, whatever characters its name holds. For reading it, and for building a throwaway copy of the project to read:
 * what Studio may write in the project stays `safePath`'s. It stays under src/ or public/, with no dot segment and no link.
 */
export async function listedPath(root: string, relative: string): Promise<string> {
  const segments = relative.split('/');
  const inside = segments.length > 1 && (segments[0] === 'src' || segments[0] === 'public');
  // A backslash separates folders on Windows, where it could climb out through a segment.
  const clean = segments.every(
    (segment) => segment !== '' && !segment.startsWith('.') && !segment.includes('\0') && !segment.includes(path.sep === '/' ? '/' : '\\'),
  );
  if (!inside || !clean) {
    throw new Error('Invalid project path');
  }
  return containedPath(root, relative);
}
/** The text of a file `walk` lists, for a scan that has to see every file to be complete. */
export async function readListedSource(root: string, relative: string, bytesMax: number): Promise<string> {
  const absolute = await listedPath(root, relative);
  if ((await stat(absolute)).size > bytesMax) {
    throw new Error(`${relative} exceeds the scan limit`);
  }
  return readFile(absolute, 'utf8');
}
/** Whether Studio can edit this file: a path its routes accept, within its editing limit (a data file's is larger, dataFileLimit.ts). */
export async function editableSource(root: string, relative: string): Promise<boolean> {
  return supportedPath(relative) && (await stat(await safePath(root, relative))).size <= sourceBytesMax(relative);
}
export async function preparePath(root: string, relative: string) {
  const absolute = await safePath(root, relative);
  await mkdir(path.dirname(absolute), { recursive: true });
  return safePath(root, relative);
}
export async function readSource(root: string, relative: string): Promise<string> {
  sourcePath(relative);
  const absolute = await safePath(root, relative);
  // A data file opens up to the data-file limit, so a room can hold what a CMS save wrote; every other file keeps MAX_SOURCE.
  if ((await stat(absolute)).size > sourceBytesMax(relative)) {
    throw isDataFile(relative) ? dataFileTooLarge() : new Error('File exceeds 1 MB limit');
  }
  return readFile(absolute, 'utf8');
}
export async function walk(root: string, directory: string): Promise<string[]> {
  const queue = [directory];
  const files: string[] = [];
  // Links are skipped, so the walk visits each folder of the project once, however many there are.
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index];
    if (!current) {
      break;
    }
    let entries;
    try {
      entries = await opendir(path.join(root, current));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    for await (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) {
        continue;
      }
      const relative = `${current}/${entry.name}`;
      if (entry.isDirectory()) {
        queue.push(relative);
      } else if (entry.isFile()) {
        files.push(relative);
      }
    }
  }
  return files.sort();
}
export async function scanProject(root: string, analysis = new ComponentAnalysis()) {
  // A name Studio cannot open (`logo@2x.png`, `Card (old).astro`) is left out of the
  // lists: reading one throws, which would stop the whole project from opening.
  const files = [...(await walk(root, 'src')), ...(await walk(root, 'public'))].filter(supportedPath);
  // Component and layout folders are the project's choice (.stacki/folders.json). Until it
  // makes one, Studio lists every .astro file outside src/pages, as it always has.
  const folders = configOf(readProjectFolders(root));
  const layoutFolders = foldersFor('layouts', folders);
  const componentFolders = foldersFor('components', folders);
  const chosen = isCustomized('components', folders) || isCustomized('layouts', folders);
  const ownComponent = (file: string) => (chosen ? folderHolding([...componentFolders, ...layoutFolders], file) !== undefined : !file.startsWith('src/pages/'));
  const componentFiles = [...packageComponentFiles(root), ...files.filter((file) => file.endsWith('.astro') && ownComponent(file))];
  const classes = new Set<string>();
  const scanned = await Promise.all(
    componentFiles.map(async (file) => {
      const source = await readComponentSource(root, file);
      // Reuse the validated component source instead of reading it twice.
      if (!file.startsWith('node_modules/')) {
        for (const name of sourceClasses(file, source)) {
          classes.add(name);
        }
      }
      const importPath = componentSpecifier(root, file);
      const owner = packageOf(file);
      const isLayout = folderHolding(layoutFolders, file) !== undefined;
      return {
        file,
        name: path.basename(file, '.astro'),
        ...(isLayout ? { isLayout: true as const } : {}),
        // The panel's group, as Desktop's scan makes it; without settings the panel derives it from the path.
        ...(chosen && !isLayout && folderHolding(componentFolders, file) !== undefined ? { folder: componentGroup(componentFolders, file) } : {}),
        ...(importPath === undefined ? {} : { importPath }),
        ...(owner === undefined
          ? {}
          : {
              origin: {
                kind: 'package' as const,
                package: owner,
                importPath: packageComponentImport(root, file) ?? '',
              },
            }),
        ...(await analysis.read(file, source, (candidate) => readComponentSource(root, candidate))),
      };
    }),
  );
  // A prop handed straight to another component takes that one's type, as Desktop's scan types it.
  const components = withForwardedTypes(scanned);
  const componentPaths = new Set(componentFiles);
  const styleFiles = files.filter((file) => /\.(css|astro)$/.test(file) && !componentPaths.has(file));
  for (const name of await scanStyleClasses(root, styleFiles)) {
    classes.add(name);
  }
  // How pages are built, from astro.config as Desktop's scan reads it (shared/properties/pageRendering.ts).
  const rendering = await readProjectRenderingFrom(root);
  return {
    workspaceId: await readWorkspaceId(root),
    // i18n-ignore: the sample project's own name (project data, not interface text).
    name: path.basename(root) === 'workspace' ? 'Example site' : path.basename(root),
    pages: files.filter((file) => /^src\/pages\/.+\.(astro|md|mdx)$/.test(file)),
    pageMetadata: await projectPageTitles(root, files, rendering),
    rendering,
    pageFolders: await projectPageFolders(root),
    collections: files.filter((file) => /^src\/(content|data)\/.+\.(json|md|mdx)$/.test(file) && !/\/studio-cms-(schema|deleted)\.json$/.test(file)),
    assets: files.filter((file) => /\.(svg|png|jpe?g|gif|webp|avif|mp4|pdf|woff2?)$/i.test(file)),
    ...(await svgComponentsFlag(root)),
    components,
    classes: [...classes].sort(),
    // The same detection Desktop's scan runs, so a Lumos site writes rem in both.
    lengthUnit: readLengthUnit(path.resolve(root)),
  };
}

/** Whether the project's installed Astro makes components of SVG files, found as Node finds it (a workspace may hold it above the project). */
async function svgComponentsFlag(root: string): Promise<{ readonly svgComponents?: true }> {
  try {
    const manifest: unknown = JSON.parse(await readFile(createRequire(path.join(path.resolve(root), 'package.json')).resolve('astro/package.json'), 'utf8'));
    return svgFilesAreComponents(record(manifest)['version']) ? { svgComponents: true } : {};
  } catch {
    // No Astro to read: nothing is offered, and the project opens all the same.
    return {};
  }
}

/** A source file's text for the scan, whole at any size: a large one must not stop the project from opening. */
export async function readScanSource(root: string, file: string): Promise<string> {
  sourcePath(file);
  return readFile(await safePath(root, file), 'utf8');
}

async function readComponentSource(root: string, file: string): Promise<string> {
  return file.startsWith('node_modules/') ? readPackageSource(root, file) : readScanSource(root, file);
}

async function scanStyleClasses(root: string, files: readonly string[]) {
  const batches = await batchedRead(files, async (file) => sourceClasses(file, await readFile(await safePath(root, file), 'utf8')));
  return new Set(batches.flat());
}

function sourceClasses(file: string, source: string): readonly string[] {
  const styles = file.endsWith('.astro') ? [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join('\n') : source;
  return [...styles.matchAll(/\.([a-zA-Z_][\w-]*)/g)].flatMap((match) => (match[1] ? [match[1]] : []));
}
