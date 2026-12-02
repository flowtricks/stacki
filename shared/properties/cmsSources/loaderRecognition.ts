// Which source kind a content collection is, from what the config reader saw of its loader (introspect.mjs) and the
// marker line at the top of Stacki's loader files. A Stacki kind needs both halves:
//   - shape: a valid `source` descriptor (sourceConfig.ts), and for a custom loader the name that kind's loader has;
//   - marker: the loader file Stacki writes for that kind starts with `// stacki:source <kind>`.
// A comment can be pasted anywhere and a descriptor can be copied into any loader, so neither alone is trusted: a
// loader that has one without the other is somebody's own code and stays read-only.
import { assert } from '../../core/assert';
import { toRecord } from '../../core/record';
import { parseSourceConfig, type SourceConfig } from './sourceConfig';
import { SOURCE_DESCRIPTORS, SOURCE_LOADER_FILES, type CmsSourceKind, type GeneratedSourceKind } from './sourceKinds';

export const LOADER_RECOGNITION_LIMITS = {
  /** The marker sits in the file's opening comment; nothing past this is read. */
  markerCharsMax: 1024,
  markerLinesMax: 8,
  loaderNameCharsMax: 128,
} as const satisfies Record<string, number>;

/** The marker word every generated loader file's opening comment carries. */
export const SOURCE_MARKER = 'stacki:source';

/** The opening line Stacki writes into a generated loader file for `kind`. */
export function sourceMarkerLine(kind: GeneratedSourceKind): string {
  return `// ${SOURCE_MARKER} ${kind} v1. Written by Stacki; safe to edit.`;
}

/** Whether a loader file's text opens with the marker for `kind`. Only the first lines count, never a later comment. */
export function hasSourceMarker(text: string, kind: GeneratedSourceKind): boolean {
  const head = text.replace(/^﻿/, '').slice(0, LOADER_RECOGNITION_LIMITS.markerCharsMax);
  const lines = head.split(/\r?\n/).slice(0, LOADER_RECOGNITION_LIMITS.markerLinesMax);
  const pattern = new RegExp(`^//\\s*${SOURCE_MARKER.replace(':', '\\:')}\\s+${kind}(?:\\s|$)`);
  return lines.some((line) => pattern.test(line.trim()));
}

/** Why a custom loader is treated as the project's own code. */
export type CodeLoaderNote = 'foreign' | 'no-marker' | 'bad-descriptor';

export type RecognizedSource =
  | { readonly kind: 'content-collection' }
  | { readonly kind: 'data-file'; readonly parser: 'none' | 'foreign' }
  | { readonly kind: 'csv-file'; readonly config: Extract<SourceConfig, { readonly kind: 'csv-file' }> }
  | { readonly kind: 'sheet-link'; readonly config: Extract<SourceConfig, { readonly kind: 'sheet-link' }> }
  | { readonly kind: 'rest-api'; readonly config: Extract<SourceConfig, { readonly kind: 'rest-api' }> }
  | { readonly kind: 'rss-feed'; readonly config: Extract<SourceConfig, { readonly kind: 'rss-feed' }> }
  | { readonly kind: 'code-loader'; readonly name: string | undefined; readonly note: CodeLoaderNote }
  /** No loader at all (a legacy collection): not listed as a source. */
  | { readonly kind: 'unlisted' };

/**
 * What the loader is, from the manifest record introspect.mjs wrote (`{ kind, file, parser, parserSource, name,
 * source }`) and a check of a loader file's marker. `markerIn` answers for a project-relative path; it is the only
 * file access recognition needs.
 */
export function recognizeLoader(loader: unknown, markerIn: (path: string, kind: GeneratedSourceKind) => boolean): RecognizedSource {
  const info = loaderInfo(loader);
  switch (info.kind) {
    case 'glob':
      return { kind: 'content-collection' };
    case 'file':
      return recognizeFile(info, markerIn);
    case 'custom':
      return recognizeCustom(info, markerIn);
    case 'none':
      return { kind: 'unlisted' };
    default: {
      const exhaustive: never = info.kind;
      return exhaustive;
    }
  }
}

/** The registry kind a recognised loader belongs to; undefined for a collection that is not listed. */
export function sourceKindOf(recognized: RecognizedSource): CmsSourceKind | undefined {
  if (recognized.kind === 'unlisted') {
    return undefined;
  }
  assert(SOURCE_DESCRIPTORS[recognized.kind].kind === recognized.kind, 'A recognised kind is in the registry');
  return recognized.kind;
}

interface LoaderInfo {
  readonly kind: 'glob' | 'file' | 'custom' | 'none';
  readonly parser: boolean;
  readonly parserSource: unknown;
  readonly name: string | undefined;
  readonly source: unknown;
}

function loaderInfo(input: unknown): LoaderInfo {
  const value = toRecord(input) ?? {};
  const raw = value['kind'];
  const kind = raw === 'glob' || raw === 'file' || raw === 'custom' ? raw : 'none';
  const name = value['name'];
  return {
    kind,
    parser: value['parser'] === true,
    parserSource: value['parserSource'],
    name: typeof name === 'string' && name.length <= LOADER_RECOGNITION_LIMITS.loaderNameCharsMax ? name : undefined,
    source: value['source'],
  };
}

function recognizeFile(info: LoaderInfo, markerIn: (path: string, kind: GeneratedSourceKind) => boolean): RecognizedSource {
  if (!info.parser) {
    return { kind: 'data-file', parser: 'none' };
  }
  // The descriptor sits on the parser (a bare `tableParser()`), or on the loader a `tableFile()` wrapper returns.
  const config = parseSourceConfig(info.parserSource ?? info.source);
  if (!config.ok || config.value.kind !== 'csv-file') {
    return { kind: 'data-file', parser: 'foreign' };
  }
  if (!markerIn(SOURCE_LOADER_FILES['csv-file'], 'csv-file')) {
    // A descriptor without the marked loader file: a copy of Stacki's parser that Stacki no longer owns.
    return { kind: 'data-file', parser: 'foreign' };
  }
  return { kind: 'csv-file', config: config.value };
}

function recognizeCustom(info: LoaderInfo, markerIn: (path: string, kind: GeneratedSourceKind) => boolean): RecognizedSource {
  const named = STACKI_LOADERS.find((candidate) => candidate.name === info.name);
  if (named === undefined) {
    return { kind: 'code-loader', name: info.name, note: 'foreign' };
  }
  const config = parseSourceConfig(info.source);
  if (!config.ok || config.value.kind !== named.kind) {
    return { kind: 'code-loader', name: info.name, note: 'bad-descriptor' };
  }
  if (!markerIn(SOURCE_LOADER_FILES[named.kind], named.kind)) {
    return { kind: 'code-loader', name: info.name, note: 'no-marker' };
  }
  const value = config.value;
  switch (value.kind) {
    case 'sheet-link':
      return { kind: 'sheet-link', config: value };
    case 'rest-api':
      return { kind: 'rest-api', config: value };
    case 'rss-feed':
      return { kind: 'rss-feed', config: value };
    // A `csv-file` descriptor never reaches here: it is a file() parser's, and no custom loader name maps to it.
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

// Each custom-loader kind and the name its loader carries, from the registry's rules.
const STACKI_LOADERS = (['sheet-link', 'rest-api', 'rss-feed'] as const).map((kind) => {
  const rule = SOURCE_DESCRIPTORS[kind].loader;
  assert(rule.kind === 'stacki-loader', 'A web source is recognised by its loader name');
  return { kind, name: rule.loaderName };
});
