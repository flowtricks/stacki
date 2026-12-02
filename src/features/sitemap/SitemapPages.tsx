// The sitemap's pages: the one thing the editor is about. Each row is a page address and whether the sitemap
// lists it: a switch where the setup lets it be changed safely, plain words otherwise, and why in the row's tip
// (no mark on every row). Folders group pages with their count and one switch for all they hold. A file that
// makes many pages is one row saying what they are made from and how many, opening onto its pages when they
// are known. A search, and All / In sitemap / Left out when some pages are left out.
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon, PencilIcon } from '../../ui/Icons';
import { SegmentedTabs } from '../../ui/SegmentedTabs';
import { Switch } from '../../ui/Switch';
import TipAnchor from '../../ui/TipAnchor';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { filterItems, leftOutCount, listedCount, type PageFilter } from './sitemapRows';
import { folderState, treeRows, visibleRows, type FolderRow, type PageItem, type PageRow, type TreeRow } from './sitemapTree';

const ROWS_SHOWN_MAX = 300;
/** A site with more pages than this opens with its folders closed. */
const OPEN_FOLDERS_PAGES_MAX = 40;
const SEARCH_PAGES_MIN = 8;

export interface SitemapPagesProps {
  readonly items: readonly PageItem[];
  readonly base: string;
  /** Undefined: the pages cannot be chosen here, and each row says where it stands. */
  readonly choose:
    | {
        readonly page: (page: PageItem, list: boolean) => void;
        readonly folder: (row: FolderRow, list: boolean) => void;
        /** Why a page's own switch does nothing: its folder holds it out. */
        readonly lockedBy: (page: PageItem) => string | undefined;
      }
    | undefined;
  /** More about one listed page (a static entry's details), opened from its row. */
  readonly details?: (page: PageItem) => ReactNode;
  readonly action?: ReactNode;
}

function indent(depth: number): { readonly paddingInlineStart: string } {
  return { paddingInlineStart: `${depth * 14}px` };
}

function FolderLine(props: { readonly row: FolderRow; readonly open: boolean; readonly onToggle: () => void; readonly choose: SitemapPagesProps['choose'] }) {
  const translate = useTranslate();
  const { row, choose } = props;
  const state = folderState(row.pages);
  const name = `${row.path}/`;
  return (
    <div className="seo-row sitemap-row sitemap-folder" style={indent(row.depth)} data-sitemap-folder={row.path}>
      <button type="button" className="seo-icon-button" aria-expanded={props.open} aria-label={name} onClick={props.onToggle}>
        {props.open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
      </button>
      <span className="seo-row-name" title={name}>
        <span className="seo-row-text">{name}</span>
        <span className="sitemap-count">{row.pages.length}</span>
      </span>
      {choose !== undefined && state !== 'unknown' && (
        <Switch
          label={translate('seo.sitemap.folder', { name })}
          checked={state === 'in'}
          mixed={state === 'mixed'}
          onToggle={() => choose.folder(row, state !== 'in')}
        />
      )}
    </div>
  );
}

/** Where a page stands, in words, for a row whose switch is not offered. */
function StateWords({ page }: { readonly page: PageItem }) {
  const translate = useTranslate();
  const words =
    page.listed === 'in' ? translate('seo.sitemap.state.in') : page.listed === 'out' ? translate('seo.sitemap.state.out') : translate('seo.sitemap.state.code');
  return <span className={`sitemap-state sitemap-state-${page.listed}`}>{words}</span>;
}

function PageLine(props: { readonly row: PageRow; readonly choose: SitemapPagesProps['choose']; readonly details: SitemapPagesProps['details'] }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const { page, depth } = props.row;
  const { choose, details } = props;
  const locked = choose?.lockedBy(page);
  const switchable = choose !== undefined && page.listed !== 'unknown';
  const more = details !== undefined && page.listed === 'in';
  const tip = locked === undefined ? page.why : translate('seo.sitemap.why.folder');
  return (
    <>
      <TipAnchor text={tip}>
        <div
          className={page.listed === 'out' ? 'seo-row sitemap-row sitemap-out' : 'seo-row sitemap-row'}
          style={indent(depth)}
          data-sitemap-path={page.path}
          data-sitemap-state={page.listed}
        >
          <span className="sitemap-gutter" aria-hidden="true" />
          <span className="seo-row-name">
            <span className="seo-row-text">{page.path}</span>
            {page.hints !== undefined && <span className="sitemap-hints">{page.hints}</span>}
          </span>
          {more && (
            <button
              type="button"
              className="seo-icon-button"
              aria-expanded={open}
              aria-label={translate('seo.sitemap.details', { name: page.path })}
              onClick={() => setOpen(!open)}
            >
              <PencilIcon size={12} />
            </button>
          )}
          {switchable ? (
            <Switch
              label={translate('seo.sitemap.include', { name: page.path })}
              checked={page.listed === 'in'}
              disabled={locked !== undefined}
              onToggle={() => choose.page(page, page.listed !== 'in')}
            />
          ) : (
            // Every address of a file as it came out is listed; its rows need no words saying so.
            (page.listed !== 'in' || page.why !== undefined) && <StateWords page={page} />
          )}
        </div>
      </TipAnchor>
      {more && open && details(page)}
    </>
  );
}

// A file that makes many pages: what they are made from and how many, opening onto them when they are known.
function RouteLine(props: { readonly row: PageRow }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const { page, depth } = props.row;
  const route = page.route;
  const pages = route?.pages ?? [];
  const total = route?.total;
  return (
    <>
      <TipAnchor text={translate('seo.sitemap.routeHelp', { path: page.path })}>
        <div className="seo-row sitemap-row sitemap-route" style={indent(depth)} data-sitemap-route={page.path}>
          {pages.length > 0 ? (
            <button
              type="button"
              className="seo-icon-button"
              aria-expanded={open}
              aria-label={translate('seo.sitemap.routeOpen', { name: route?.label ?? page.path })}
              onClick={() => setOpen(!open)}
            >
              {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
            </button>
          ) : (
            <span className="sitemap-gutter" aria-hidden="true" />
          )}
          <span className="seo-row-name">
            <span className="seo-row-text">{route?.label ?? page.path}</span>
          </span>
          <span className="sitemap-count">
            {total === undefined ? translate('seo.sitemap.routeUnknown') : translate('seo.sitemap.routeCount', { count: total })}
          </span>
        </div>
      </TipAnchor>
      {open &&
        pages.slice(0, ROWS_SHOWN_MAX).map((each) => (
          <TipAnchor key={each.url} text={each.why}>
            <div className="seo-row sitemap-row sitemap-route-page" style={indent(depth + 1)} data-sitemap-path={each.path} data-sitemap-state={each.listed}>
              <span className="sitemap-gutter" aria-hidden="true" />
              <span className="seo-row-name">
                <span className="seo-row-text">{each.path}</span>
              </span>
              <StateWords page={each} />
            </div>
          </TipAnchor>
        ))}
    </>
  );
}

function PageFilters({
  items,
  filter,
  onFilter,
}: {
  readonly items: readonly PageItem[];
  readonly filter: PageFilter;
  readonly onFilter: (filter: PageFilter) => void;
}) {
  const translate = useTranslate();
  // Pages, not rows: a file that makes many pages counts each of them.
  const counts = { in: listedCount(items), out: leftOutCount(items) };
  return (
    <SegmentedTabs<PageFilter>
      label={translate('seo.sitemap.filter')}
      value={filter}
      onPick={onFilter}
      className={{ track: 'sitemap-filter' }}
      tabs={[
        { value: 'all', label: translate('seo.sitemap.filter.all') },
        { value: 'in', label: translate('seo.sitemap.filter.in'), badge: String(counts.in) },
        { value: 'out', label: translate('seo.sitemap.filter.out'), badge: String(counts.out) },
      ]}
    />
  );
}

export function SitemapPages({ items, base, choose, details, action }: SitemapPagesProps) {
  const translate = useTranslate();
  const [filter, setFilter] = useState<PageFilter>('all');
  const filtering = items.some((item) => item.listed === 'out' || (item.route?.pages ?? []).some((page) => page.listed === 'out'));
  const kept = useMemo(() => filterItems(items, filtering ? filter : 'all'), [items, filter, filtering]);
  const rows = useMemo<readonly TreeRow[]>(() => treeRows(kept, base), [kept, base]);
  const [query, setQuery] = useState('');
  // The folders the person opened or closed, against how the list starts.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const startsClosed = items.length > OPEN_FOLDERS_PAGES_MAX;
  const closed = useMemo(
    () => new Set(rows.flatMap((row) => (row.kind === 'folder' && startsClosed !== toggled.has(row.path) ? [row.path] : []))),
    [rows, startsClosed, toggled],
  );
  const shown = visibleRows(rows, closed, query);
  const flip = (path: string): void => {
    const next = new Set(toggled);
    if (!next.delete(path)) {
      next.add(path);
    }
    setToggled(next);
  };
  return (
    <SeoSection title={translate('seo.sitemap.pages')} {...(action === undefined ? {} : { action })}>
      {(items.length >= SEARCH_PAGES_MIN || filtering) && (
        <div className="sitemap-tools">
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
          {filtering && <PageFilters items={items} filter={filter} onFilter={setFilter} />}
        </div>
      )}
      <div className={rows.some((row) => row.kind === 'folder') ? 'seo-card seo-list' : 'seo-card seo-list sitemap-flat'} data-sitemap-pages>
        {shown.length === 0 && <div className="seo-empty-line">{translate('seo.sitemap.noMatch')}</div>}
        {shown.slice(0, ROWS_SHOWN_MAX).map((row) => {
          if (row.kind === 'folder') {
            return <FolderLine key={`folder:${row.path}`} row={row} open={!closed.has(row.path)} onToggle={() => flip(row.path)} choose={choose} />;
          }
          return row.page.kind === 'dynamic' ? (
            <RouteLine key={`route:${row.page.url}`} row={row} />
          ) : (
            <PageLine key={`page:${row.page.url}`} row={row} choose={choose} details={details} />
          );
        })}
        {shown.length > ROWS_SHOWN_MAX && <div className="seo-empty-line">{translate('seo.sitemap.more', { count: shown.length - ROWS_SHOWN_MAX })}</div>}
      </div>
    </SeoSection>
  );
}
