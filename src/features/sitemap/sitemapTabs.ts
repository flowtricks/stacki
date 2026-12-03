// The page list's tabs: the pages the sitemap lists, the pages of the project it misses (each with why), and the
// addresses added by hand. Each tab carries its count; a tab with nothing in it is left out, but "Listed" always
// shows. Pure, so the counts and what each tab keeps are testable without a screen.
import { assert } from '../../../shared/core/assert';
import { filterItems, summaryOf } from './sitemapRows';
import type { PageItem } from './sitemapTree';

export const PAGE_TABS = ['listed', 'missing', 'extra'] as const;
export type PageTab = (typeof PAGE_TABS)[number];

export type TabCounts = Readonly<Record<PageTab, number>>;

export function tabCounts(items: readonly PageItem[]): TabCounts {
  const summary = summaryOf(items);
  const counts = { listed: summary.all - summary.out, missing: summary.out, extra: summary.extra };
  assert(counts.listed >= 0, 'No more pages are missing than there are');
  assert(counts.extra <= summary.all, 'Addresses added by hand are among the pages');
  return counts;
}

/** The tabs worth showing: Listed always, the others only while they hold something. */
export function shownTabs(counts: TabCounts): readonly PageTab[] {
  return PAGE_TABS.filter((tab) => tab === 'listed' || counts[tab] > 0);
}

/** The pages a tab keeps; a file that makes many pages stays while any of its pages does. */
export function tabItems(items: readonly PageItem[], tab: PageTab): readonly PageItem[] {
  switch (tab) {
    case 'listed': {
      const kept = items.filter((item) => item.listed !== 'out');
      assert(kept.length <= items.length, 'A tab only takes pages away');
      return kept;
    }
    case 'missing':
      return filterItems(items, 'out');
    case 'extra':
      return filterItems(items, 'extra');
    default: {
      const exhaustive: never = tab;
      return exhaustive;
    }
  }
}
