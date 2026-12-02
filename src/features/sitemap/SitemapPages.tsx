// The sitemap's pages: the one thing the editor is about. One summary line counts them in plain words ("22 pages ·
// 3 from content · 1 built on each visit · 2 left out"), each count a chip that filters the list. Below it, a
// compact tree (PageRows.tsx): folders with their count, pages named as the Pages panel names them, and each file
// that makes many pages from content under its collection, folded until opened. What holds for every page ("Set by
// code") is said once, beside the heading, never on each row. A search keeps the tree and marks what matched. Rows
// are drawn a step at a time (ROWS_STEP), with "Show more" below, so a site of thousands of addresses never draws
// them all at once.
import { useMemo, useState, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { EmptyState } from '../../ui/EmptyState';
import TipAnchor from '../../ui/TipAnchor';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { FolderLine, PageLine, RouteLine, ShowMore, type RowNames, type RowTools } from './PageRows';
import { NO_FACTS, type PageFacts } from './sitemapFacts';
import { filterItems, sharedState, summaryOf, type PageFilter, type PageSummary } from './sitemapRows';
import { SitemapIcon } from './SitemapStart';
import { treeRows, visibleRows, type PageItem, type TreeRow } from './sitemapTree';

/** Rows drawn at a time; each "Show more" draws this many again. */
export const ROWS_STEP = 200;
/** A site with more pages than this opens with its folders closed. */
const OPEN_FOLDERS_PAGES_MAX = 40;
const SEARCH_PAGES_MIN = 8;
const NAMES_KEY = 'stacki.sitemap.names';

export interface SitemapPagesProps {
  readonly items: readonly PageItem[];
  readonly base: string;
  readonly choose: RowTools['choose'];
  /** Hide from sitemap and Show in sitemap, for a generated sitemap (useSitemapHiding.tsx). */
  readonly hide?: RowTools['hide'];
  /** Changes an address added by hand. */
  readonly edit?: RowTools['edit'];
  /** More about one listed page (a static entry's details), opened from its row. */
  readonly details?: (page: PageItem) => ReactNode;
  /** What the Pages panel knows of each page (titles, built on each visit); none in a host without the scan. */
  readonly facts?: PageFacts;
  readonly openPage?: RowTools['openPage'];
  readonly remove?: RowTools['remove'];
  /** Names the project, so titles or paths is remembered for it. */
  readonly project?: string;
  /** A quiet button beside the heading (Choose pages here). */
  readonly action?: ReactNode;
}

const CHIPS: readonly { readonly filter: PageFilter; readonly words: MessageKey }[] = [
  { filter: 'all', words: 'seo.sitemap.pageCount' },
  { filter: 'content', words: 'seo.sitemap.summary.content' },
  { filter: 'server', words: 'seo.sitemap.summary.server' },
  { filter: 'out', words: 'seo.sitemap.summary.out' },
  { filter: 'extra', words: 'seo.sitemap.summary.extra' },
];

/** The summary line: every count above nothing, each a chip that filters the list (a second click shows all). */
function Summary({
  summary,
  filter,
  onFilter,
}: {
  readonly summary: PageSummary;
  readonly filter: PageFilter;
  readonly onFilter: (filter: PageFilter) => void;
}) {
  const translate = useTranslate();
  return (
    <div className="sitemap-summary" role="group" aria-label={translate('seo.sitemap.filter')} data-sitemap-summary>
      {CHIPS.filter((chip) => chip.filter === 'all' || summary[chip.filter] > 0).map((chip) => (
        <button
          key={chip.filter}
          type="button"
          className={chip.filter === filter ? 'sitemap-chip is-on' : 'sitemap-chip'}
          aria-pressed={chip.filter === filter}
          data-sitemap-chip={chip.filter}
          onClick={() => onFilter(chip.filter === filter ? 'all' : chip.filter)}
        >
          {translate(chip.words, { count: summary[chip.filter] })}
        </button>
      ))}
    </div>
  );
}

function rememberedNames(project: string | undefined): RowNames {
  if (project === undefined) {
    return 'titles';
  }
  try {
    return window.localStorage.getItem(`${NAMES_KEY}:${project}`) === 'paths' ? 'paths' : 'titles';
  } catch {
    return 'titles';
  }
}

function rememberNames(project: string | undefined, names: RowNames): void {
  if (project === undefined) {
    return;
  }
  try {
    window.localStorage.setItem(`${NAMES_KEY}:${project}`, names);
  } catch {
    // A window without storage forgets the choice; the list still switches.
  }
}

function NamesToggle({ names, onNames }: { readonly names: RowNames; readonly onNames: (names: RowNames) => void }) {
  const translate = useTranslate();
  return (
    <TipAnchor text={translate('seo.sitemap.pathsOnlyHelp')}>
      <button
        type="button"
        className={names === 'paths' ? 'sitemap-names is-on' : 'sitemap-names'}
        aria-pressed={names === 'paths'}
        data-sitemap-names
        onClick={() => onNames(names === 'paths' ? 'titles' : 'paths')}
      >
        {translate('seo.sitemap.pathsOnly')}
      </button>
    </TipAnchor>
  );
}

function Row({
  row,
  closed,
  flip,
  tools,
}: {
  readonly row: TreeRow;
  readonly closed: boolean;
  readonly flip: (path: string) => void;
  readonly tools: RowTools;
}) {
  if (row.kind === 'folder') {
    return <FolderLine row={row} open={tools.query.trim() !== '' || !closed} onToggle={() => flip(row.path)} tools={tools} />;
  }
  return row.page.kind === 'dynamic' ? <RouteLine row={row} tools={tools} /> : <PageLine row={row} tools={tools} />;
}

export function SitemapPages({ items, base, choose, hide, edit, details, facts = NO_FACTS, openPage, remove, project, action }: SitemapPagesProps) {
  const translate = useTranslate();
  const [filter, setFilter] = useState<PageFilter>('all');
  const summary = useMemo(() => summaryOf(items), [items]);
  const kept = useMemo(() => filterItems(items, filter), [items, filter]);
  const rows = useMemo<readonly TreeRow[]>(() => treeRows(kept, base), [kept, base]);
  const [query, setQuery] = useState('');
  const [names, setNames] = useState<RowNames>(() => rememberedNames(project));
  const [shownMax, setShownMax] = useState(ROWS_STEP);
  // The folders the person opened or closed, against how the list starts.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const startsClosed = items.length > OPEN_FOLDERS_PAGES_MAX;
  const closed = useMemo(
    () => new Set(rows.flatMap((row) => (row.kind === 'folder' && startsClosed !== toggled.has(row.path) ? [row.path] : []))),
    [rows, startsClosed, toggled],
  );
  const shown = useMemo(() => visibleRows(rows, closed, query), [rows, closed, query]);
  const shared = sharedState(items);
  if (items.length === 0) {
    return (
      <div data-sitemap-pages-empty>
        <EmptyState icon={<SitemapIcon size={18} />} title={translate('seo.sitemap.resultEmpty')} />
      </div>
    );
  }
  const flip = (path: string): void => {
    const next = new Set(toggled);
    if (!next.delete(path)) {
      next.add(path);
    }
    setToggled(next);
  };
  const switchNames = (next: RowNames): void => {
    setNames(next);
    rememberNames(project, next);
  };
  const tools: RowTools = { choose, hide, remove, edit, details, openPage, facts, names, query, shared };
  const drawn = shown.slice(0, shownMax);
  assert(drawn.length <= shownMax, 'Rows are drawn a step at a time');
  const titled = facts.byPath.size > 0;
  return (
    <SeoSection
      title={translate('seo.sitemap.pages')}
      note={shared === 'unknown' ? { label: translate('seo.sitemap.state.code'), tip: translate('seo.sitemap.why.code') } : undefined}
      {...(action === undefined && !titled
        ? {}
        : {
            action: (
              <span className="sitemap-head-actions">
                {titled && <NamesToggle names={names} onNames={switchNames} />}
                {action}
              </span>
            ),
          })}
    >
      <Summary summary={summary} filter={filter} onFilter={setFilter} />
      {items.length >= SEARCH_PAGES_MIN && (
        <input
          type="text"
          className="sitemap-search"
          value={query}
          placeholder={translate('seo.sitemap.search')}
          aria-label={translate('seo.sitemap.search')}
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query !== '') {
              event.stopPropagation();
              setQuery('');
            }
          }}
        />
      )}
      <div className="seo-card sitemap-list" data-sitemap-pages>
        {shown.length === 0 && <div className="seo-empty-line">{translate('seo.sitemap.noMatch')}</div>}
        {drawn.map((row) => (
          <Row key={`${row.kind}:${row.kind === 'folder' ? row.path : row.page.url}`} row={row} closed={closed.has(row.path)} flip={flip} tools={tools} />
        ))}
        {shown.length > shownMax && <ShowMore count={Math.min(ROWS_STEP, shown.length - shownMax)} onMore={() => setShownMax(shownMax + ROWS_STEP)} />}
      </div>
    </SeoSection>
  );
}
