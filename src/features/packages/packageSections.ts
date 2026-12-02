// The list's sections: "Needs attention" first, then "Runs your website", "Helps build it" and "Not recognized"
// (each row in exactly one), narrowed by the search when there is one, with the rule for which open by default.
// Pure; the open state a person chose is kept by sectionMemory.ts.
import { assert } from '../../../shared/core/assert';
import type { PackageGroup } from '../../../shared/properties/packages/packageGlossary';
import type { Advisory, PackageRow } from '../../../shared/properties/packages/packagesContract';
import { needsAttention, rowMarks, type RowMark } from './packageMarks';

export const SECTION_IDS = ['attention', 'site', 'build', 'unknown'] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export const LIST_LIMITS = {
  /** The search field shows only for a list longer than this: a short list is scanned faster than searched. */
  searchFromRowsMin: 9,
  /** A section with more rows than this starts closed, so one long group does not push the others away. */
  openRowsMax: 10,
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
    const marks = rowMarks(row, advisories);
    const id: SectionId = needsAttention(marks) ? 'attention' : groupSection(row.group);
    buckets.get(id)?.push({ row, marks });
  }
  const sections = SECTION_IDS.flatMap((id) => {
    const listed = buckets.get(id) ?? [];
    return listed.length === 0 ? [] : [{ id, rows: listed }];
  });
  assert(sections.reduce((total, section) => total + section.rows.length, 0) <= rows.length, 'packageSections: every row is listed at most once');
  return sections;
}

function groupSection(group: PackageGroup): SectionId {
  return group;
}

/** "Needs attention" always starts open; another section starts open while it is short. */
export function sectionOpenByDefault(section: Section): boolean {
  assert(section.rows.length > 0, 'sectionOpenByDefault: only non-empty sections are drawn');
  return section.id === 'attention' || section.rows.length <= LIST_LIMITS.openRowsMax;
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
