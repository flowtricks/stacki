// The list's sections, by what a package is for (docs/packages-panel.md): Astro and its integrations, design and
// UI, fonts, tools, and "Other" last. Each row is in exactly one, and stays there whatever the checks find: a
// security issue or an update is a mark on the row and a count in "Keep things up to date", never a move to another
// group. Whether package.json lists it as a dependency or a dev dependency is an advanced detail, shown only in the
// package's details. Pure; the open state a person chose is kept by sectionMemory.ts.
import { assert } from '../../../shared/core/assert';
import type { Advisory, PackageRow } from '../../../shared/properties/packages/packagesContract';
import { rowMarks, type RowMark } from './packageMarks';

export const SECTION_IDS = ['astro', 'design', 'fonts', 'tools', 'other'] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export const LIST_LIMITS = {
  /** The filter field shows from this many packages: a shorter list is scanned faster than searched. */
  searchFromRowsMin: 6,
  /** A section with more rows than this starts closed, so one long group does not push the others away. */
  openRowsMax: 12,
  /** What the search keeps of what is typed. */
  queryCharsMax: 80,
} as const satisfies Record<string, number>;

export interface ListedRow {
  readonly row: PackageRow;
  readonly marks: readonly RowMark[];
}

export interface Section {
  readonly id: SectionId;
  readonly rows: readonly ListedRow[];
}

/**
 * Packages a designer reaches for to shape how a site looks and moves: styling, animation, icons, UI frameworks and
 * images. Exact names; scopes are below. Short on purpose: anything not here falls to the other rules.
 */
const DESIGN_NAMES: ReadonlySet<string> = new Set([
  'alpinejs',
  'animejs',
  'autoprefixer',
  'embla-carousel',
  'framer-motion',
  'gsap',
  'lenis',
  'lucide',
  'lucide-static',
  'motion',
  'postcss',
  'preact',
  'react',
  'react-dom',
  'sass',
  'sharp',
  'solid-js',
  'svelte',
  'swiper',
  'tailwindcss',
  'vue',
]);
const DESIGN_SCOPES = ['@tailwindcss/', '@iconify/', '@iconify-json/', '@splidejs/', '@studio-freight/'] as const;
const FONT_SCOPES = ['@fontsource/', '@fontsource-variable/', '@expo-google-fonts/'] as const;
/** Astro packages that are tools rather than parts of the site. */
const ASTRO_TOOLS: ReadonlySet<string> = new Set(['@astrojs/check', 'prettier-plugin-astro']);

/** The section a package belongs in, from its name, the glossary's group, how it is listed and where it is used. */
export function sectionOf(row: PackageRow): SectionId {
  if (ASTRO_TOOLS.has(row.name)) {
    return 'tools';
  }
  if (row.name === 'astro' || row.integration || row.name.startsWith('@astrojs/')) {
    return 'astro';
  }
  if (row.uses.includes('integration') || row.uses.includes('adapter')) {
    return 'astro';
  }
  if (FONT_SCOPES.some((scope) => row.name.startsWith(scope))) {
    return 'fonts';
  }
  if (DESIGN_NAMES.has(row.name) || DESIGN_SCOPES.some((scope) => row.name.startsWith(scope))) {
    return 'design';
  }
  if (row.group === 'build' || row.section === 'devDependencies' || row.name.startsWith('@types/')) {
    return 'tools';
  }
  return row.uses.includes('styles') ? 'design' : 'other';
}

/** True when the row's name or its plain words hold every word typed (case-insensitive). */
export function rowMatches(row: PackageRow, words: string, query: string): boolean {
  const terms = query
    .trim()
    .toLowerCase()
    .slice(0, LIST_LIMITS.queryCharsMax)
    .split(/\s+/)
    .filter((term) => term.length > 0);
  if (terms.length === 0) {
    return true;
  }
  const haystack = `${row.name} ${words}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

/** Astro itself first, then by name: the framework is what every other package in the section plugs into. */
function byName(left: ListedRow, right: ListedRow): number {
  if (left.row.name === 'astro') {
    return -1;
  }
  if (right.row.name === 'astro') {
    return 1;
  }
  return left.row.name < right.row.name ? -1 : left.row.name > right.row.name ? 1 : 0;
}

/** The non-empty sections in order; `words` gives a row's plain words for the search. */
export function packageSections(
  rows: readonly PackageRow[],
  advisories: readonly Advisory[],
  query: string,
  words: (row: PackageRow) => string,
): readonly Section[] {
  const buckets = new Map<SectionId, ListedRow[]>(SECTION_IDS.map((id) => [id, []]));
  for (const row of rows) {
    if (!rowMatches(row, words(row), query)) {
      continue;
    }
    buckets.get(sectionOf(row))?.push({ row, marks: rowMarks(row, advisories) });
  }
  const sections = SECTION_IDS.flatMap((id) => {
    const listed = buckets.get(id) ?? [];
    return listed.length === 0 ? [] : [{ id, rows: [...listed].sort(byName) }];
  });
  assert(sections.reduce((total, section) => total + section.rows.length, 0) <= rows.length, 'packageSections: every row is listed at most once');
  assert(
    sections.every((section, index) => section.id !== 'other' || index === sections.length - 1),
    'packageSections: Other is last',
  );
  return sections;
}

/** A section starts open while it is short; a long one starts closed so the others stay in view. */
export function sectionOpenByDefault(section: Section): boolean {
  assert(section.rows.length > 0, 'sectionOpenByDefault: only non-empty sections are drawn');
  return section.rows.length <= LIST_LIMITS.openRowsMax;
}

/** Where a key moves the focus among `count` stops from `index`; -1 for a key that does not move it. */
export function stopIndex(key: string, index: number, count: number): number {
  assert(index >= 0, 'stopIndex: the focus is on a stop');
  assert(index < count, 'stopIndex: the focus is among the stops');
  switch (key) {
    case 'ArrowDown':
      return Math.min(index + 1, count - 1);
    case 'ArrowUp':
      return Math.max(index - 1, 0);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return -1;
  }
}
