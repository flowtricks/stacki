// Which panel opens for a place data is kept, decided without touching any:
// the host (Desktop, Studio) turns the plan into its own state changes. Pure,
// so each kind's routing is tested on its own (dataHomeRoute.test.js).
//
// - A content collection, or one fed by a web source: the CMS panel's Content
//   Collections, on that collection's table (read-only with Refresh for a web source).
// - A connected CMS: that connection in the CMS panel, on the document type.
// - A data file the CMS panel lists: its table; a data module's single values: the file's
//   fields; anything else (a data file outside src/, one the panel does not list): the file as code.
// - A frontmatter variable: the page's Frontmatter settings (frontmatterVariable.ts).

import { assert } from '../../../../shared/core/assert';
import type { OpenableDataHome } from './dataHomeHost';

export type DataHomeRoute =
  | { readonly kind: 'content-collection'; readonly collection: string }
  | { readonly kind: 'connected-cms'; readonly connectionId: string; readonly collection: string }
  | { readonly kind: 'cms-data-file'; readonly rel: string }
  | { readonly kind: 'cms-file-fields'; readonly fileRel: string; readonly label: string }
  | { readonly kind: 'project-file'; readonly file: string }
  | { readonly kind: 'frontmatter'; readonly name: string };

/** The CMS panel's data files, by their catalog address under src/ (`data/team.json`, `consts.ts#NAV`, `consts.ts#*general`). */
export interface DataFileCatalog {
  readonly rels: ReadonlySet<string>;
}

const SOURCE_PREFIX = 'src/';
// The catalog's address of a module's single values (jsCollections.ts GENERAL).
const GENERAL = '*general';

export function dataHomeRoute(home: OpenableDataHome, catalog: DataFileCatalog | undefined): DataHomeRoute {
  switch (home.kind) {
    case 'frontmatter-variable':
      return { kind: 'frontmatter', name: home.name };
    case 'content-collection':
    case 'remote-source':
      return { kind: 'content-collection', collection: home.collection };
    case 'cms':
      return { kind: 'connected-cms', connectionId: home.connectionId, collection: home.collection };
    case 'data-file':
      return dataFileRoute(home.file, home.exportName, catalog);
    default: {
      const exhaustive: never = home;
      return exhaustive;
    }
  }
}

function dataFileRoute(file: string, exportName: string | undefined, catalog: DataFileCatalog | undefined): DataHomeRoute {
  assert(file.length > 0, 'dataFileRoute: a file');
  if (!file.startsWith(SOURCE_PREFIX) || catalog === undefined) {
    return { kind: 'project-file', file };
  }
  const rel = file.slice(SOURCE_PREFIX.length);
  assert(!rel.startsWith('/'), 'dataFileRoute: a catalog address is relative to src/');
  if (exportName === undefined) {
    return catalog.rels.has(rel) ? { kind: 'cms-data-file', rel } : { kind: 'project-file', file };
  }
  const address = `${rel}#${exportName}`;
  if (catalog.rels.has(address)) {
    return { kind: 'cms-data-file', rel: address };
  }
  // A single value (a title, a year) is one of the file's fields, not a table of its own.
  if (catalog.rels.has(`${rel}#${GENERAL}`)) {
    return { kind: 'cms-file-fields', fileRel: rel, label: rel };
  }
  return { kind: 'project-file', file };
}
