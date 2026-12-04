// The sitemap's pages: the one thing the panel is about. Tabs with counts say what is listed, what of the project
// is missing (each with why) and what was added by hand; a search finds a page by its name or its path and keeps
// the tree, marking what matched. Below, a flat tree on the panel's background (PageRows.tsx): folders with their
// count, pages named as the Pages panel names them, and each file that makes many pages from content under its
// collection, folded until opened. Which folders are open is remembered per project.
//
// The tree works from the keyboard: Tab enters it, the arrows move between rows (right opens a folder, left
// closes it or goes to its parent), Home and End jump, Enter opens a folder or a row's menu. Rows are drawn a step
// at a time (ROWS_STEP), with "Show more" below, so a site of thousands of addresses never draws them all at once.
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { EmptyState } from '../../ui/EmptyState';
import Popup from '../../ui/Popup';
import { SearchField } from '../../ui/SearchField';
import { SegmentedTabs } from '../../ui/SegmentedTabs';
import { SitemapHelp } from './SitemapHelp';
import { FolderLine, PageLine, RouteLine, ShowMore, type RowNames, type RowTools } from './PageRows';
import { NO_FACTS, type PageFacts } from './sitemapFacts';
import { rememberedOpen, rememberOpen, toggledAfter } from './sitemapOpen';
import { shownTabs, tabCounts, tabItems, type PageTab } from './sitemapTabs';
import { SitemapIcon } from './SitemapStart';
import { treeRows, visibleRows, type PageItem, type TreeRow } from './sitemapTree';

/** Rows drawn at a time; each "Show more" draws this many again. */
export const ROWS_STEP = 200;
/** A site with more pages than this opens with its folders closed. */
const OPEN_FOLDERS_PAGES_MAX = 40;
const SEARCH_PAGES_MIN = 8;

export interface SitemapPagesProps {
  readonly items: readonly PageItem[];
  readonly base: string;
  readonly choose: RowTools['choose'];
  /** Hide from sitemap and Show in sitemap, for a generated sitemap (useSitemapHiding.tsx). */
  readonly hide?: RowTools['hide'];
  /** Changes an address added by hand. */
  readonly edit?: RowTools['edit'];
  /** One listed page's options (a static entry's details), drawn in a dialog opened from its row. */
  readonly details?: (page: PageItem) => ReactNode;
  /** What the Pages panel knows of each page (titles, built on each visit); none in a host without the scan. */
  readonly facts?: PageFacts;
  readonly openPage?: RowTools['openPage'];
  readonly remove?: RowTools['remove'];
  /** Names the project, so which folders are open is remembered for it. */
  readonly project?: string;
  /** Titles with paths, or paths alone (the header's menu switches it). */
  readonly names?: RowNames;
}

const TAB_WORDS: Readonly<Record<PageTab, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  listed: { label: 'sitemapPanel.tab.listed', help: 'sitemapPanel.help.listed' },
  missing: { label: 'sitemapPanel.tab.missing', help: 'sitemapPanel.help.missing' },
  extra: { label: 'sitemapPanel.tab.extra', help: 'sitemapPanel.help.extra' },
};

function rowKey(row: TreeRow): string {
  if (row.kind === 'folder') {
    return `folder:${row.path}`;
  }
  return row.page.kind === 'dynamic' ? `route:${row.page.path}` : `page:${row.page.url}`;
}

/** Moves the focus through the tree's rows by key; returns whether the key was the tree's. */
function moveInTree(event: KeyboardEvent<HTMLDivElement>): boolean {
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-sitemap-row]')];
  const current = event.target instanceof HTMLElement ? (event.target.closest<HTMLElement>('[data-sitemap-row]') ?? undefined) : undefined;
  const at = current === undefined ? -1 : rows.indexOf(current);
  const focus = (index: number): boolean => {
    const target = rows[Math.min(Math.max(index, 0), rows.length - 1)];
    target?.focus();
    return target !== undefined;
  };
  const expanded = current?.getAttribute('aria-expanded');
  switch (event.key) {
    case 'ArrowDown':
      return focus(at + 1);
    case 'ArrowUp':
      return focus(at < 0 ? 0 : at - 1);
    case 'Home':
      return focus(0);
    case 'End':
      return focus(rows.length - 1);
    case 'ArrowRight':
      if (expanded === 'false') {
        current?.querySelector<HTMLButtonElement>('.sitemap-twisty-button')?.click();
        return true;
      }
      return focus(at + 1);
    case 'ArrowLeft': {
      if (expanded === 'true') {
        current?.querySelector<HTMLButtonElement>('.sitemap-twisty-button')?.click();
        return true;
      }
      const level = Number(current?.getAttribute('aria-level') ?? '1');
      for (let index = at - 1; index >= 0; index -= 1) {
        if (Number(rows[index]?.getAttribute('aria-level') ?? '1') < level) {
          return focus(index);
        }
      }
      return true;
    }
    case 'Enter':
    case 'ContextMenu': {
      if (current === undefined || event.target !== current) {
        return false;
      }
      const twisty = current.querySelector<HTMLButtonElement>('.sitemap-twisty-button');
      const button = event.key === 'Enter' && twisty !== null ? twisty : current.querySelector<HTMLButtonElement>('[data-sitemap-row-menu]');
      button?.click();
      return button !== null;
    }
    default:
      return false;
  }
}

function Row({ row, open, flip, tools }: { readonly row: TreeRow; readonly open: boolean; readonly flip: (key: string) => void; readonly tools: RowTools }) {
  const key = rowKey(row);
  if (row.kind === 'folder') {
    return <FolderLine row={row} open={tools.query.trim() !== '' || open} onToggle={() => flip(key)} tools={tools} />;
  }
  return row.page.kind === 'dynamic' ? <RouteLine row={row} tools={tools} open={open} onToggle={() => flip(key)} /> : <PageLine row={row} tools={tools} />;
}

function OptionsDialog({ page, body, onClose }: { readonly page: PageItem; readonly body: ReactNode; readonly onClose: () => void }) {
  const translate = useTranslate();
  const title = translate('sitemapPanel.options.title', { name: page.title ?? page.path });
  return (
    <Popup className="modal sitemap-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{title}</div>
          <div className="modal-body sitemap-dialog-body" data-sitemap-options={page.path}>
            {body}
          </div>
          <div className="modal-footer">
            <button type="button" className="primary" onClick={close}>
              {translate('sitemapPanel.dialog.done')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

export function SitemapPages({ items, base, choose, hide, edit, details, facts = NO_FACTS, openPage, remove, project, names = 'titles' }: SitemapPagesProps) {
  const translate = useTranslate();
  const counts = useMemo(() => tabCounts(items), [items]);
  const tabs = shownTabs(counts);
  const [picked, setPicked] = useState<PageTab>('listed');
  const tab = tabs.includes(picked) ? picked : 'listed';
  const kept = useMemo(() => tabItems(items, tab), [items, tab]);
  const rows = useMemo<readonly TreeRow[]>(() => treeRows(kept, base), [kept, base]);
  const [query, setQuery] = useState('');
  const [shownMax, setShownMax] = useState(ROWS_STEP);
  // The rows the person opened or closed, against how the list starts; remembered per project.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => rememberedOpen(project));
  const [detailFor, setDetailFor] = useState<PageItem | undefined>(undefined);
  const tree = useRef<HTMLDivElement>(null);
  const foldersStartClosed = items.length > OPEN_FOLDERS_PAGES_MAX;
  // A folder starts open on a small site; a content group always starts folded.
  const isOpen = (row: TreeRow): boolean => {
    const startsOpen = row.kind === 'folder' && !foldersStartClosed;
    return startsOpen !== toggled.has(rowKey(row));
  };
  const closed = new Set(rows.flatMap((row) => (row.kind === 'folder' && !isOpen(row) ? [row.path] : [])));
  const shown = visibleRows(rows, closed, query);
  if (items.length === 0) {
    return (
      <div data-sitemap-pages-empty>
        <EmptyState icon={<SitemapIcon size={18} />} title={translate('seo.sitemap.resultEmpty')} />
      </div>
    );
  }
  const flip = (key: string): void => {
    const next = toggledAfter(toggled, key);
    setToggled(next);
    rememberOpen(project, next);
  };
  const tools: RowTools = { choose, hide, remove, edit, details: details === undefined ? undefined : setDetailFor, openPage, facts, names, query };
  const drawn = shown.slice(0, shownMax);
  assert(drawn.length <= shownMax, 'Rows are drawn a step at a time');
  const detailBody = detailFor === undefined || details === undefined ? undefined : details(detailFor);
  return (
    <section className="sitemap-pages" aria-label={translate('seo.sitemap.pages')} data-sitemap-pages-section>
      <div className="sitemap-tabs-row">
        {/* One kind of page alone needs no switch: a quiet heading, without the count the header already gives. Two
            or more get the app's segmented control, one track and the chosen segment's fill. */}
        {tabs.length > 1 ? (
          <SegmentedTabs<PageTab>
            tabs={tabs.map((each) => ({ value: each, label: translate(TAB_WORDS[each].label), badge: String(counts[each]) }))}
            value={tab}
            label={translate('seo.sitemap.filter')}
            className={{ track: 'sitemap-tabs', tab: 'sitemap-tab' }}
            onPick={(next) => {
              setPicked(next);
              setShownMax(ROWS_STEP);
            }}
          />
        ) : (
          <span className="sitemap-pages-heading" data-sitemap-pages-heading>
            {translate('seo.sitemap.pages')}
          </span>
        )}
        <SitemapHelp text={translate(TAB_WORDS[tab].help)} topic={`tab-${tab}`} />
      </div>
      {items.length >= SEARCH_PAGES_MIN && (
        <SearchField
          label={translate('seo.sitemap.search')}
          value={query}
          className="sitemap-search"
          clearLabel={translate('sitemapPanel.search.clear')}
          onChange={setQuery}
        />
      )}
      <div
        ref={tree}
        className="sitemap-list"
        role="tree"
        aria-label={translate('seo.sitemap.pages')}
        tabIndex={drawn.length > 0 ? 0 : -1}
        data-sitemap-pages
        onFocus={(event) => {
          // Tab lands on the tree; the focus goes on to its first row, so the arrows start from there.
          if (event.target === event.currentTarget) {
            event.currentTarget.querySelector<HTMLElement>('[data-sitemap-row]')?.focus();
          }
        }}
        onKeyDown={(event) => {
          if (moveInTree(event)) {
            event.preventDefault();
          }
        }}
      >
        {shown.length === 0 && (
          <div className="sitemap-no-match" role="status" data-sitemap-no-match>
            {query.trim() === '' ? translate('sitemapPanel.tab.empty') : translate('sitemapPanel.search.none', { query: query.trim() })}
          </div>
        )}
        {drawn.map((row) => (
          <Row key={rowKey(row)} row={row} open={isOpen(row)} flip={flip} tools={tools} />
        ))}
        {shown.length > shownMax && <ShowMore count={Math.min(ROWS_STEP, shown.length - shownMax)} onMore={() => setShownMax(shownMax + ROWS_STEP)} />}
      </div>
      {detailFor !== undefined && detailBody !== undefined && <OptionsDialog page={detailFor} body={detailBody} onClose={() => setDetailFor(undefined)} />}
    </section>
  );
}
