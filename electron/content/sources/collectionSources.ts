// A content collection's place in the source registry, as main and Studio's server see it: which kind it is
// (loaderRecognition.ts, with the marker read from the project's loader files), whether the build's rows were
// checked (buildCheck.ts), and the access its listing gets. The CMS table reads only the answer
// (shared/properties/cmsSources/collectionSource.ts); every rule lives here or in the shared registry.
import fs from 'node:fs';
import path from 'node:path';

import { assert } from '../../../shared/core/assert';
import { kindAccess, type CollectionSource, COLLECTION_SOURCE_LIMITS } from '../../../shared/properties/cmsSources/collectionSource';
import { hasSourceMarker, LOADER_RECOGNITION_LIMITS, recognizeLoader, type RecognizedSource } from '../../../shared/properties/cmsSources/loaderRecognition';
import type { GeneratedSourceKind } from '../../../shared/properties/cmsSources/sourceKinds';
import { csvFieldKeyOf } from '../../../shared/properties/dataSources/csv/csvFieldKeys';
import { cmsSourcePath } from '../../lib/contentPaths';
import type { ContentCollection, ListResult } from '../contentEntries';
import { checkBuild, type ParserRunner } from './buildCheck';
import { feedRowsOf } from './feed/feedEntries';

/** The collection's recognised source; `unlisted` for one with no loader. */
export function recognizeCollection(projectPath: string, collection: ContentCollection): RecognizedSource {
  assert(path.isAbsolute(projectPath), 'A collection is recognised in a project by its full path');
  return recognizeLoader(collection.loader, (relative, kind) => markerIn(projectPath, relative, kind));
}

/** The access the collection's listing gets: its kind's, narrowed by what the listing found. */
export function collectionSourceOf(projectPath: string, collection: ContentCollection, listed: ListResult): CollectionSource | undefined {
  const recognized = recognizeCollection(projectPath, collection);
  if (recognized.kind === 'unlisted') {
    return undefined;
  }
  const skippedRows = Math.min(listed.skippedRows ?? 0, COLLECTION_SOURCE_LIMITS.rowsCountMax);
  if (listed.buildCheck === 'threw') {
    const detail = (listed.failure ?? '').slice(0, COLLECTION_SOURCE_LIMITS.detailCharsMax);
    return { kind: recognized.kind, access: { kind: 'read', reason: 'parser-failed', detail }, skippedRows };
  }
  const access = kindAccess(recognized.kind);
  // The page address column's field key, as the loader names it (csvFieldKeys of a lone name; a header that repeats
  // a key is rare enough that the host's own refusal covers it).
  const address = recognized.kind === 'csv-file' ? { addressField: csvFieldKeyOf(recognized.config.idColumn) } : {};
  // A feed's address and the time its rows file says it was fetched: the menu opens it, Refresh's tooltip says when.
  const web =
    recognized.kind === 'rss-feed'
      ? { web: { url: recognized.config.url, fetchedAtMs: feedRowsOf(projectPath, collection.name, recognized.config)?.fetchedAtMs } }
      : {};
  if (access.kind === 'edit' && listed.readOnly) {
    // An editable kind whose rows Stacki cannot safely write right now (the build reads the file differently).
    return { kind: recognized.kind, access: { kind: 'read', reason: 'differs-from-build' }, skippedRows, ...address };
  }
  return { kind: recognized.kind, access, skippedRows, ...address, ...web };
}

/** Whether the collection is listed in the CMS panel at all: every recognised kind, never one with no loader. */
export function isListedSource(projectPath: string, collection: ContentCollection): boolean {
  return recognizeCollection(projectPath, collection).kind !== 'unlisted';
}

/**
 * The collections with the build's rows attached to every file() collection that has a parser. Without a runner (a
 * host that cannot run the config, a test) the collections come back as they were and Stacki's own reading stands.
 */
export async function withBuildChecks(
  projectPath: string,
  collections: readonly ContentCollection[],
  run: ParserRunner | undefined,
): Promise<readonly ContentCollection[]> {
  if (run === undefined) {
    return collections;
  }
  const checked: ContentCollection[] = [];
  for (const collection of collections) {
    const loader = collection.loader;
    if (loader?.kind === 'file' && loader.parser === true && typeof loader.file === 'string') {
      const absolute = cmsSourcePath(projectPath, loader.file.replace(/^\.\//, ''));
      const build = await checkBuild(run, { collection: collection.name, projectPath, absolute });
      checked.push({ ...collection, build });
    } else {
      checked.push(collection);
    }
  }
  assert(checked.length === collections.length, 'Every collection is kept through the build check');
  return checked;
}

// Whether the loader file Stacki writes for `kind` opens with its marker. Only the file's first bytes are read.
function markerIn(projectPath: string, relative: string, kind: GeneratedSourceKind): boolean {
  const absolute = path.join(projectPath, relative);
  assert(absolute.startsWith(projectPath), 'A loader file sits inside its project');
  let handle: number | undefined;
  try {
    handle = fs.openSync(absolute, 'r');
    const buffer = Buffer.alloc(LOADER_RECOGNITION_LIMITS.markerCharsMax);
    const read = fs.readSync(handle, buffer, 0, buffer.length, 0);
    return hasSourceMarker(buffer.subarray(0, read).toString('utf8'), kind);
  } catch {
    return false;
  } finally {
    if (handle !== undefined) {
      fs.closeSync(handle);
    }
  }
}
