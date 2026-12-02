// Where a value a page binds is really kept, and so where it is best edited: a
// list written out in the frontmatter, an Astro content collection, a connected
// CMS's document type, a data file in the project, a collection fed by a web
// source, or nowhere a visual editor can reach (code only).
//
// The answer is read from the code, never by running it (resolveDataHome.ts).
// It is a discriminated union so each destination carries only what opening it
// needs, and `reason` says, in a stable machine code, why the reader decided.

import type { CmsSourceKind } from '../../../shared/properties/cmsSources/sourceKinds';

/** The connected-CMS systems Stacki can open a document type in (shared/properties/cmsConnections.ts). */
export type DataHomeCms = 'sanity' | 'payload';

/** The web sources a content collection can be fed by: read-only tables with a Refresh. */
export type DataHomeRemoteKind = Extract<CmsSourceKind, 'sheet-link' | 'rest-api' | 'rss-feed'>;

export type DataHomeReason =
  | 'literal'
  | 'get-collection'
  | 'groq-query'
  | 'payload-find'
  | 'data-import'
  | 'data-module-literal'
  | 'dynamic'
  | 'unknown-call'
  | 'remote-fetch'
  | 'cms-not-connected'
  | 'unknown-collection'
  | 'prop'
  | 'not-declared'
  | 'package'
  | 'outside-project'
  | 'too-large'
  | 'not-found'
  | 'hops-limit'
  | 'files-limit'
  | 'bytes-limit'
  | 'cycle';

/**
 * Where the data lives. `file` is the project-relative file the decisive code
 * is in: the page for a frontmatter literal, the module whose call reads the
 * collection for a collection, the data file itself for a data file.
 */
export type DataHome =
  | { readonly kind: 'frontmatter-variable'; readonly name: string; readonly file: string; readonly reason: DataHomeReason }
  | { readonly kind: 'content-collection'; readonly collection: string; readonly file: string; readonly reason: DataHomeReason }
  | {
      readonly kind: 'remote-source';
      readonly collection: string;
      readonly sourceKind: DataHomeRemoteKind;
      readonly file: string;
      readonly reason: DataHomeReason;
    }
  | {
      readonly kind: 'cms';
      readonly system: DataHomeCms;
      readonly connectionId: string;
      readonly collection: string;
      readonly file: string;
      readonly reason: DataHomeReason;
    }
  | {
      readonly kind: 'data-file';
      readonly file: string;
      /** The export that holds the data in a script module (`NAV` in src/consts.ts); undefined for a JSON/YAML/CSV file. */
      readonly exportName: string | undefined;
      readonly reason: DataHomeReason;
    }
  | { readonly kind: 'code-only'; readonly file: string; readonly reason: DataHomeReason };

export type DataHomeKind = DataHome['kind'];

/** The project's content collections, as the content config lists them, or unknown when they could not be read. */
export type KnownCollections =
  | { readonly kind: 'known'; readonly list: readonly { readonly name: string; readonly sourceKind: CmsSourceKind | undefined }[] }
  | { readonly kind: 'unknown' };

/** A saved CMS connection, as far as routing to it cares. */
export interface KnownConnection {
  readonly id: string;
  readonly kind: 'sanity' | 'payload' | 'custom';
}

/** A loop around the bound field: `services.map((service) => …)` is `{ item: 'service', list: 'services' }`. */
export interface LoopScope {
  readonly item: string;
  readonly list: string;
}

export interface DataHomeInput {
  /** The name the chip reads first: `services` for `services`, `service` for `service.title`. */
  readonly name: string;
  /** The file being edited, project-relative (`src/pages/index.astro`). */
  readonly file: string;
  readonly frontmatter: string;
  /** The loops around the field, outermost first. */
  readonly loops: readonly LoopScope[];
  readonly collections: KnownCollections;
  readonly connections: readonly KnownConnection[];
}

/** One module read for the resolver: its project-relative path and text, or why it could not be read. */
export type ModuleRead =
  | { readonly kind: 'read'; readonly file: string; readonly text: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'too-large' }
  | { readonly kind: 'refused' };

/** Where an import points, without reading it: a data file's bytes are none of the resolver's business. */
export type ModuleLocation = { readonly kind: 'found'; readonly file: string } | { readonly kind: 'missing' } | { readonly kind: 'refused' };

/**
 * How the resolver reaches other files: the host reads them (over IPC in
 * Desktop). `fromFile` is project-relative; the host resolves `spec` the way
 * the bundler does (relative, `@/` alias) and refuses anything outside the project.
 */
export interface ModuleReader {
  readonly read: (fromFile: string, spec: string) => Promise<ModuleRead>;
  readonly locate: (fromFile: string, spec: string) => Promise<ModuleLocation>;
}
