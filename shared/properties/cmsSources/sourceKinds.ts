// The CMS source registry: every place a collection's rows can come from, as one closed union, and one descriptor
// per kind saying what Stacki may do with it. Adding a kind is one row in SOURCE_DESCRIPTORS plus the compile errors
// every exhaustive switch then raises, so no screen can forget a kind (docs/cms-sources-astro-facts.md).
//
// Why a table and not scattered checks: before this file, "can this be edited" was answered separately by the content
// scan (loader kind), the remote service (inFiles) and the table (addItem). A descriptor answers it once.
import { assert } from '../../core/assert';
import type { MessageKey } from '../i18n/messageRef';

/**
 * Where a collection's rows come from.
 * - `content-collection`: a `glob()` collection, one file per entry.
 * - `data-file`: a `file()` collection (JSON, YAML, TOML) or a project data file, every row in one file.
 * - `connected-cms`: a saved Sanity, Payload or custom CMS connection.
 * - `code-loader`: a collection built by a loader in the project that Stacki did not write; read-only.
 * - `csv-file`: a spreadsheet file in the project, read through Stacki's `tableFile()` wrapper.
 * - `sheet-link`, `rest-api`, `rss-feed`: rows fetched from the web by a loader Stacki wrote; read-only.
 */
export const CMS_SOURCE_KINDS = ['content-collection', 'data-file', 'connected-cms', 'code-loader', 'csv-file', 'sheet-link', 'rest-api', 'rss-feed'] as const;
export type CmsSourceKind = (typeof CMS_SOURCE_KINDS)[number];

/** The kinds Stacki writes loader code for: the ones an Add source menu offers beside a plain collection. */
export const GENERATED_SOURCE_KINDS = ['csv-file', 'sheet-link', 'rest-api', 'rss-feed'] as const satisfies readonly CmsSourceKind[];
export type GeneratedSourceKind = (typeof GENERATED_SOURCE_KINDS)[number];

/** What Stacki may do with a kind. Each is a fact about the kind, never about one collection's current state. */
export interface SourceCapabilities {
  /** Rows can be changed, added and removed in Stacki. */
  readonly editable: boolean;
  /** Rows come from the web and can be fetched again on demand. */
  readonly refreshable: boolean;
  /** The source can need a key (a `.env` secret or a saved connection key). */
  readonly needsSecret: boolean;
  /** The kind uses Astro's content layer (`file()` parsers or custom loaders), which starts at Astro 5.0.0. */
  readonly requiresAstro5: boolean;
}

/** The registry's icon names; the renderer maps each to a Central icon (src/features/cms/sources/sourceIcons.tsx). */
export type SourceIcon = 'collection' | 'file' | 'cms' | 'code' | 'table' | 'link' | 'globe' | 'feed';

/**
 * How a kind's columns get their field types. `schema`: from the collection's zod schema; `column-sniff`: guessed from
 * a sample of text cells (CSV, sheets); `item-sniff`: guessed from sampled JSON items; `fixed-feed`: one fixed feed
 * shape; `remote-schema`: the connected CMS's own schema.
 */
export type FieldTypeMapping = 'schema' | 'column-sniff' | 'item-sniff' | 'fixed-feed' | 'remote-schema';

/**
 * How the content scan recognises a kind (loaderRecognition.ts). `stacki-parser` and `stacki-loader` need both the
 * loader's shape (a plain `source` descriptor, and for a custom loader its name) and the Stacki marker in the loader
 * file: a comment alone, or a shape alone, is never trusted.
 */
export type LoaderRule =
  | { readonly kind: 'glob' }
  | { readonly kind: 'file' }
  | { readonly kind: 'stacki-parser'; readonly loaderFile: string }
  | { readonly kind: 'stacki-loader'; readonly loaderName: string; readonly loaderFile: string }
  | { readonly kind: 'any-custom' }
  | { readonly kind: 'not-a-loader' };

/** What a kind's generated code touches. The texts are written by later stages (sourceRecipes.ts). */
export type RecipeFile =
  | { readonly action: 'create-once'; readonly path: string }
  | { readonly action: 'patch-config' }
  | { readonly action: 'create-optional'; readonly path: string };

export interface SourceDescriptor<K extends CmsSourceKind = CmsSourceKind> {
  readonly kind: K;
  /** The kind's name in the Add source menu and tooltips, in words a client knows. */
  readonly labelKey: MessageKey;
  readonly icon: SourceIcon;
  readonly capabilities: SourceCapabilities;
  readonly fieldTypes: FieldTypeMapping;
  readonly loader: LoaderRule;
  /** Files the kind's generated code creates or edits; empty for kinds Stacki does not generate. */
  readonly recipe: readonly RecipeFile[];
}

/** Where Stacki writes each generated loader. One fixed path per kind keeps recognition a file check, not a search. */
export const SOURCE_LOADER_FILES = {
  'csv-file': 'src/loaders/table-file.ts',
  'sheet-link': 'src/loaders/sheet-link.ts',
  'rest-api': 'src/loaders/rest-json.ts',
  'rss-feed': 'src/loaders/stacki-feed.ts',
} as const satisfies Readonly<Record<GeneratedSourceKind, string>>;

/** The `name` each generated custom loader carries; `refreshContent({ loaders })` refreshes by it (facts §3). */
export const SOURCE_LOADER_NAMES = {
  'sheet-link': 'stacki-sheet',
  'rest-api': 'stacki-rest',
  'rss-feed': 'stacki-feed',
} as const satisfies Readonly<Record<Exclude<GeneratedSourceKind, 'csv-file'>, string>>;

const LOCAL = { refreshable: false, needsSecret: false } as const;
const CONFIG = { action: 'patch-config' } as const;

export const SOURCE_DESCRIPTORS = {
  'content-collection': {
    kind: 'content-collection',
    labelKey: 'cmsSources.kind.contentCollection',
    icon: 'collection',
    capabilities: { ...LOCAL, editable: true, requiresAstro5: false },
    fieldTypes: 'schema',
    loader: { kind: 'glob' },
    recipe: [],
  },
  'data-file': {
    kind: 'data-file',
    labelKey: 'cmsSources.kind.dataFile',
    icon: 'file',
    capabilities: { ...LOCAL, editable: true, requiresAstro5: false },
    fieldTypes: 'schema',
    loader: { kind: 'file' },
    recipe: [],
  },
  'connected-cms': {
    kind: 'connected-cms',
    labelKey: 'cmsSources.kind.connectedCms',
    icon: 'cms',
    capabilities: { editable: true, refreshable: false, needsSecret: true, requiresAstro5: false },
    fieldTypes: 'remote-schema',
    loader: { kind: 'not-a-loader' },
    recipe: [],
  },
  'code-loader': {
    kind: 'code-loader',
    labelKey: 'cmsSources.kind.codeLoader',
    icon: 'code',
    capabilities: { ...LOCAL, editable: false, requiresAstro5: true },
    fieldTypes: 'schema',
    loader: { kind: 'any-custom' },
    recipe: [],
  },
  'csv-file': {
    kind: 'csv-file',
    labelKey: 'cmsSources.kind.csvFile',
    icon: 'table',
    capabilities: { ...LOCAL, editable: true, requiresAstro5: true },
    fieldTypes: 'column-sniff',
    loader: { kind: 'stacki-parser', loaderFile: SOURCE_LOADER_FILES['csv-file'] },
    recipe: [{ action: 'create-once', path: SOURCE_LOADER_FILES['csv-file'] }, CONFIG, { action: 'create-optional', path: 'src/data/<name>.csv' }],
  },
  'sheet-link': {
    kind: 'sheet-link',
    labelKey: 'cmsSources.kind.sheetLink',
    icon: 'link',
    capabilities: { editable: false, refreshable: true, needsSecret: false, requiresAstro5: true },
    fieldTypes: 'column-sniff',
    loader: { kind: 'stacki-loader', loaderName: SOURCE_LOADER_NAMES['sheet-link'], loaderFile: SOURCE_LOADER_FILES['sheet-link'] },
    // The sheet loader imports the CSV codec from the table-file loader, so both exist.
    recipe: [{ action: 'create-once', path: SOURCE_LOADER_FILES['csv-file'] }, { action: 'create-once', path: SOURCE_LOADER_FILES['sheet-link'] }, CONFIG],
  },
  'rest-api': {
    kind: 'rest-api',
    labelKey: 'cmsSources.kind.restApi',
    icon: 'globe',
    capabilities: { editable: false, refreshable: true, needsSecret: true, requiresAstro5: true },
    fieldTypes: 'item-sniff',
    loader: { kind: 'stacki-loader', loaderName: SOURCE_LOADER_NAMES['rest-api'], loaderFile: SOURCE_LOADER_FILES['rest-api'] },
    recipe: [{ action: 'create-once', path: SOURCE_LOADER_FILES['rest-api'] }, CONFIG],
  },
  'rss-feed': {
    kind: 'rss-feed',
    labelKey: 'cmsSources.kind.rssFeed',
    icon: 'feed',
    capabilities: { editable: false, refreshable: true, needsSecret: false, requiresAstro5: true },
    fieldTypes: 'fixed-feed',
    loader: { kind: 'stacki-loader', loaderName: SOURCE_LOADER_NAMES['rss-feed'], loaderFile: SOURCE_LOADER_FILES['rss-feed'] },
    recipe: [{ action: 'create-once', path: SOURCE_LOADER_FILES['rss-feed'] }, CONFIG],
  },
} as const satisfies { readonly [K in CmsSourceKind]: SourceDescriptor<K> };

/** One kind's descriptor. */
export function sourceDescriptor<K extends CmsSourceKind>(kind: K): (typeof SOURCE_DESCRIPTORS)[K] {
  const descriptor = SOURCE_DESCRIPTORS[kind];
  assert(descriptor.kind === kind, 'A source descriptor is filed under its own kind');
  return descriptor;
}

/** Whether `input` names a kind; the boundary's check before a kind read from IPC or disk is used. */
export function isCmsSourceKind(input: unknown): input is CmsSourceKind {
  return typeof input === 'string' && CMS_SOURCE_KINDS.some((kind) => kind === input);
}

/** Whether a kind is one Stacki writes loader code for. */
export function isGeneratedSourceKind(kind: CmsSourceKind): kind is GeneratedSourceKind {
  return GENERATED_SOURCE_KINDS.some((generated) => generated === kind);
}
