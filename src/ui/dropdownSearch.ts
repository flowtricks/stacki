// The Dropdown's search (Dropdown.tsx): how a typed query folds, which options it finds, and in what order. Kept apart
// from the component so the ranking is tested without a browser.
import { assert } from '../../shared/core/assert';

/** What a search reads of an option. */
export interface SearchableOption {
  readonly label: string;
  readonly hint?: string;
  readonly group?: string;
  readonly keywords?: string;
  readonly pinned?: boolean;
}

/**
 * The options a search finds, best first: an option whose name or one of its words (an alias in `keywords`) is the
 * query, then one whose name or a word starts with it, then one that holds it anywhere. Within a rank the list keeps
 * its own order, and a list in groups keeps its order outright, so no group is split by ranking. A pinned option (a
 * "None" row) is always found and keeps its place at the top of its rank.
 */
export function searchMatches<O extends SearchableOption>(options: readonly O[], queryText: string): readonly O[] {
  assert(queryText !== '', 'searchMatches: a search has text');
  const ranked: { readonly option: O; readonly rank: number }[] = [];
  for (const option of options) {
    const rank = option.pinned === true ? -1 : searchRank(option, queryText);
    if (rank !== undefined) {
      ranked.push({ option, rank });
    }
  }
  if (options.some((option) => option.group !== undefined)) {
    return ranked.map((entry) => entry.option);
  }
  // Among exact and prefix matches the shorter name is the nearer one (TypeSpec before TypeScript with Tags); a
  // stable sort keeps the list's own order for the rest.
  const nearness = (entry: { readonly option: O; readonly rank: number }): number => (entry.rank <= 1 ? entry.option.label.length : 0);
  return [...ranked].sort((first, second) => first.rank - second.rank || nearness(first) - nearness(second)).map((entry) => entry.option);
}

// 0 for an exact name or word, 1 for a prefix, 2 for anywhere; undefined when the option does not match.
function searchRank(option: SearchableOption, queryText: string): number | undefined {
  const label = foldForSearch(option.label);
  const words = foldForSearch(option.keywords ?? '')
    .split(/\s+/)
    .filter((word) => word !== '');
  if (label === queryText || words.includes(queryText)) {
    return 0;
  }
  if (label.startsWith(queryText) || words.some((word) => word.startsWith(queryText))) {
    return 1;
  }
  const haystack = foldForSearch(`${option.label} ${option.hint || ''} ${option.group || ''} ${option.keywords || ''}`);
  return haystack.includes(queryText) ? 2 : undefined;
}

/** Text as a search compares it: lower case with accents removed, so "cafe" finds "Café". */
export function foldForSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
