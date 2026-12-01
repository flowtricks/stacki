// The pages of the sitemap with a switch each, folders with one switch for all they hold, and a search.
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon, PencilIcon } from '../../ui/Icons';
import InfoHint from '../../ui/InfoHint';
import { Switch } from '../../ui/Switch';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { folderState, treeRows, visibleRows, type FolderRow, type PageItem, type PageRow, type TreeRow } from './sitemapTree';

const ROWS_SHOWN_MAX = 300;
/** A site with more pages than this opens with its folders closed. */
const OPEN_FOLDERS_PAGES_MAX = 40;
const SEARCH_PAGES_MIN = 8;

export interface SitemapPagesProps {
  readonly items: readonly PageItem[];
  readonly base: string;
  /** Undefined: the pages cannot be chosen here, and are shown as they stand. */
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
    <div className="seo-row sitemap-row sitemap-folder" style={indent(row.depth)}>
      <button type="button" className="seo-icon-button" aria-expanded={props.open} aria-label={name} onClick={props.onToggle}>
        {props.open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
      </button>
      <span className="seo-row-name" title={name}>
        <span className="seo-row-text">{name}</span>
        <span className="seo-muted">{row.pages.length}</span>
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

function PageLine(props: { readonly row: PageRow; readonly choose: SitemapPagesProps['choose']; readonly details: SitemapPagesProps['details'] }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const { page, depth } = props.row;
  const { choose, details } = props;
  const locked = choose?.lockedBy(page);
  let control: ReactNode;
  if (page.kind === 'dynamic') {
    control = (
      <span className="sitemap-state">
        {translate('seo.sitemap.dynamic')}
        <InfoHint text={translate('seo.sitemap.dynamicHelp')} />
      </span>
    );
  } else if (page.listed === 'unknown') {
    control = <InfoHint text={translate('seo.sitemap.unknownHelp')} />;
  } else {
    control = (
      <>
        {locked !== undefined && <InfoHint text={translate('seo.sitemap.coveredHelp')} />}
        <Switch
          label={translate('seo.sitemap.include', { name: page.path })}
          checked={page.listed === 'in'}
          disabled={choose === undefined || locked !== undefined}
          onToggle={() => choose?.page(page, page.listed !== 'in')}
        />
      </>
    );
  }
  const more = details !== undefined && page.listed === 'in';
  return (
    <>
      <div className={page.listed === 'out' ? 'seo-row sitemap-row sitemap-out' : 'seo-row sitemap-row'} style={indent(depth)} data-sitemap-path={page.path}>
        <span className="sitemap-gutter" aria-hidden="true" />
        <span className="seo-row-name" title={page.url}>
          <span className="seo-row-text">{page.path}</span>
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
        {control}
      </div>
      {more && open && details(page)}
    </>
  );
}

export function SitemapPages({ items, base, choose, details, action }: SitemapPagesProps) {
  const translate = useTranslate();
  const rows = useMemo<readonly TreeRow[]>(() => treeRows(items, base), [items, base]);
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
      <div className={rows.some((row) => row.kind === 'folder') ? 'seo-card seo-list' : 'seo-card seo-list sitemap-flat'}>
        {shown
          .slice(0, ROWS_SHOWN_MAX)
          .map((row) =>
            row.kind === 'folder' ? (
              <FolderLine key={`folder:${row.path}`} row={row} open={!closed.has(row.path)} onToggle={() => flip(row.path)} choose={choose} />
            ) : (
              <PageLine key={`page:${row.page.url}`} row={row} choose={choose} details={details} />
            ),
          )}
        {shown.length > ROWS_SHOWN_MAX && <div className="seo-empty-line">{translate('seo.sitemap.more', { count: shown.length - ROWS_SHOWN_MAX })}</div>}
      </div>
    </SeoSection>
  );
}
