// How an opened package row names the files it is used in (owner, 2026-12-02): by kind (a component, a page, code,
// a style, content, a config file) and by the shortest name that still tells the listed files apart. A component or
// page is named without its folders or extension ("AboutTimeline"); other files keep their extension
// ("astro.config.mjs", "content.ts"); when names collide, the fewest trailing folders that separate them are added
// ("global/Motion", "content/Motion"). The full path stays in the tooltip. Pure and bounded.
import { assert } from '../../../shared/core/assert';

export const FILE_KINDS = ['component', 'page', 'code', 'style', 'content', 'config'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export interface ShortName {
  /** The path as given, with `/` separators. */
  readonly path: string;
  readonly kind: FileKind;
  /** What the row says, last: the file's own name. */
  readonly name: string;
  /** The trailing folders needed to tell it apart, "global"; undefined when the name alone is unique. */
  readonly folders: string | undefined;
}

/** A listed path never has more folders than this; a deeper one is shortened from the front. */
const SEGMENTS_MAX = 64;
const COMPONENT = /\.(?:astro|vue|svelte|jsx|tsx)$/i;
const STYLE = /\.(?:css|scss|sass|less|pcss)$/i;
const CONTENT = /\.(?:md|mdx|markdoc|json|ya?ml|toml|csv)$/i;
const CONFIG = /(?:^|\/)(?:[^/]+\.config\.[cm]?[jt]s|tsconfig(?:\.[^/]+)?\.json|package\.json|\.prettierrc(?:\.[a-z]+)?)$/i;

function normalized(path: string): string {
  return path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
}

export function fileKindOf(path: string): FileKind {
  const file = normalized(path);
  assert(file.length > 0, 'fileKindOf: a file has a path');
  if (CONFIG.test(file)) {
    return 'config';
  }
  if (file.startsWith('src/pages/') && (COMPONENT.test(file) || CONTENT.test(file))) {
    return 'page';
  }
  if (COMPONENT.test(file)) {
    return 'component';
  }
  if (STYLE.test(file)) {
    return 'style';
  }
  if (CONTENT.test(file)) {
    return 'content';
  }
  return file.includes('/') ? 'code' : 'config';
}

interface Entry {
  readonly path: string;
  readonly kind: FileKind;
  readonly folders: readonly string[];
  readonly base: string;
  depth: number;
  withExtension: boolean;
}

function labelOf(entry: Entry): string {
  const name = entry.withExtension ? entry.base : stripped(entry);
  const folders = entry.folders.slice(entry.folders.length - entry.depth);
  return [...folders, name].join('/');
}

function stripped(entry: Pick<Entry, 'kind' | 'base'>): string {
  if (entry.kind !== 'component' && entry.kind !== 'page') {
    return entry.base;
  }
  const dot = entry.base.lastIndexOf('.');
  return dot > 0 ? entry.base.slice(0, dot) : entry.base;
}

/** Each path's shortest name that no other listed path shares; a path listed twice is listed once. */
export function shortNames(paths: readonly string[]): readonly ShortName[] {
  const entries: Entry[] = [];
  for (const given of paths) {
    const path = normalized(given);
    if (path.length === 0 || entries.some((entry) => entry.path === path)) {
      continue;
    }
    const segments = path.split('/').filter((segment) => segment.length > 0);
    const base = segments.pop() ?? path;
    entries.push({ path, kind: fileKindOf(path), folders: segments.slice(-SEGMENTS_MAX), base, depth: 0, withExtension: false });
  }
  // Each round adds one folder to every name still shared; a name with no folder left keeps its extension instead.
  for (let round = 0; round <= SEGMENTS_MAX + 1; round += 1) {
    const byLabel = new Map<string, Entry[]>();
    for (const entry of entries) {
      byLabel.set(labelOf(entry), [...(byLabel.get(labelOf(entry)) ?? []), entry]);
    }
    const shared = [...byLabel.values()].filter((group) => group.length > 1);
    if (shared.length === 0) {
      break;
    }
    for (const group of shared) {
      // Names that differ only by extension ("Card.astro", "Card.tsx") are told apart by it before any folder.
      const bases = new Set(group.map((entry) => entry.base));
      if (bases.size > 1 && group.some((entry) => !entry.withExtension)) {
        for (const entry of group) {
          entry.withExtension = true;
        }
        continue;
      }
      for (const entry of group) {
        if (entry.depth < entry.folders.length) {
          entry.depth += 1;
        } else {
          entry.withExtension = true;
        }
      }
    }
  }
  const names = entries.map((entry): ShortName => {
    const name = entry.withExtension ? entry.base : stripped(entry);
    const folders = entry.depth === 0 ? undefined : entry.folders.slice(entry.folders.length - entry.depth).join('/');
    return { path: entry.path, kind: entry.kind, name, folders };
  });
  assert(names.length <= paths.length, 'shortNames: never more names than paths');
  return names;
}
