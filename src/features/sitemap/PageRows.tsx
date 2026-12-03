// One row of the sitemap's page list each: a folder, a page, or a file that makes many pages from content. Every
// row leads with the icon the Pages panel gives its kind (a page, the homepage, a folder, content) or a link for an
// address added by hand, and names the page as the Pages panel does with its address quiet beside it (or the
// address alone, when the person asks for paths). A row carries a mark only where it differs from the rest: built on
// each visit (the server icon), not in the sitemap (dimmed, with the eye-off icon), set by code, not a page here;
// why is in each mark's tip. What can be done to a row (open the page, copy its address, leave it out or list it
// again, remove an address, open its details) shows on hover and on keyboard focus.
import { useEffect, useState, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import type { ScanPage } from '../../../shared/properties/projectScan';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { pageFolderDisplayName } from '../../lib/pageName';
import { useCopy } from '../../ui/copyText';
import { reportErrorToast } from '../../ui/errorNotices';
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  CmsIcon,
  CopyIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  HideIcon,
  HomeIcon,
  LinkIcon,
  PencilIcon,
  PreviewIcon,
} from '../../ui/Icons';
import { renderingModeIcon } from '../../ui/renderingModeIcon';
import Menu, { useMenuTrigger, type MenuEntry } from '../../ui/Menu';
import TipAnchor from '../../ui/TipAnchor';
import { factOf, rowIcon, rowTitle, type PageFacts, type RowIcon } from './sitemapFacts';
import { pageTotal, writtenPath } from './sitemapRows';
import { markedParts, splitPath } from './sitemapSearch';
import { folderState, pageMatches, type FolderRow, type PageItem, type PageRow } from './sitemapTree';
import type { HideTool, RowHideAction } from './useSitemapHiding';

/** How far each level of the tree steps in: enough to read the nesting, little enough for a narrow panel. */
const INDENT_PX = 12;
/** The pages of one collection drawn at a time; more come with "Show more". */
export const ROUTE_PAGES_STEP = 100;

/** Rows name pages by their titles (the Pages panel's) with the address quiet beside, or by the address alone. */
export type RowNames = 'titles' | 'paths';

/** What every row may do and know, from the list. */
export interface RowTools {
  /** Undefined: the pages cannot be chosen here. */
  readonly choose:
    | {
        readonly page: (page: PageItem, list: boolean) => void;
        readonly folder: (row: FolderRow, list: boolean) => void;
        /** Why a page's own choice does nothing: its folder holds it out. */
        readonly lockedBy: (page: PageItem) => string | undefined;
      }
    | undefined;
  /**
   * Hide from sitemap and Show in sitemap, for a generated sitemap: every row's action and its tip, off with the
   * reason where it cannot be done here. Undefined where the person may not change files, or for a static file
   * (which uses `choose`).
   */
  readonly hide: HideTool | undefined;
  /** Takes an address added by hand off the list; undefined where those cannot be changed here. */
  readonly remove: ((url: string) => void) | undefined;
  /** Changes an address added by hand to what was typed; undefined where those cannot be changed here. */
  readonly edit: ((url: string, typed: string) => void) | undefined;
  /** More about one listed page (a static entry's details), opened from its row. */
  readonly details: ((page: PageItem) => ReactNode) | undefined;
  /** Shows a page of the project in the Pages panel and on the canvas; undefined where there is no canvas. */
  readonly openPage: ((page: ScanPage) => void) | undefined;
  readonly facts: PageFacts;
  readonly names: RowNames;
  readonly query: string;
  /** Every page stands here, said once by the list's heading, so no row says it again. */
  readonly shared: 'unknown' | undefined;
}

function indent(depth: number): { readonly paddingInlineStart: string } {
  assert(depth >= 0, 'A depth is never negative');
  return { paddingInlineStart: `${depth * INDENT_PX + 4}px` };
}

const ICONS: Readonly<Record<RowIcon, ReactNode>> = {
  home: <HomeIcon size={14} />,
  page: <FileIcon size={14} />,
  content: <CmsIcon size={14} />,
  link: <LinkIcon size={14} />,
};

function LeadIcon({ icon }: { readonly icon: RowIcon }) {
  return (
    <span className="sitemap-icon" data-sitemap-icon={icon}>
      {ICONS[icon]}
    </span>
  );
}

function Marked({ text, query }: { readonly text: string; readonly query: string }) {
  return (
    <>
      {markedParts(text, query).map((part, index) =>
        part.match ? (
          <mark key={index} className="sitemap-match">
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** A path as a quiet parent and an emphasised last part; the parent gives way first when the row is narrow. */
export function PathName({ path, query }: { readonly path: string; readonly query: string }) {
  const { parent, last } = splitPath(path);
  return (
    <span className="sitemap-name" dir="ltr" data-sitemap-name>
      {parent !== '' && (
        <span className="sitemap-parent">
          <Marked text={parent} query={query} />
        </span>
      )}
      <span className="sitemap-last">
        <Marked text={last} query={query} />
      </span>
    </span>
  );
}

/** A title first, its address quiet after it; the address gives way first. */
function TitledName({ title, path, query }: { readonly title: string; readonly path: string; readonly query: string }) {
  return (
    <span className="sitemap-name" data-sitemap-name data-sitemap-title={title}>
      <span className="sitemap-last">
        <Marked text={title} query={query} />
      </span>
      <span className="sitemap-parent sitemap-address" dir="ltr">
        <Marked text={path} query={query} />
      </span>
    </span>
  );
}

function RowName({ title, path, tools }: { readonly title: string | undefined; readonly path: string; readonly tools: RowTools }) {
  if (title === undefined || tools.names === 'paths') {
    return <PathName path={path} query={tools.query} />;
  }
  return <TitledName title={title} path={path} query={tools.query} />;
}

/** The words of the one text mark a page carries where it differs; undefined when it does not need words. */
function wordsOf(page: PageItem, shared: RowTools['shared']): MessageKey | undefined {
  if (page.compared === 'result-only') {
    return 'seo.sitemap.mark.resultOnly';
  }
  if (page.listed === 'unknown') {
    return shared === 'unknown' ? undefined : 'seo.sitemap.state.code';
  }
  return undefined;
}

/** The small "Hidden" a row not in the sitemap carries, with why in its tip; the row itself is dimmed. */
function HiddenMark({ tip }: { readonly tip: string }) {
  const translate = useTranslate();
  return (
    <TipAnchor text={tip} className="sitemap-mark-anchor">
      <span className="sitemap-mark sitemap-mark-hidden" tabIndex={0} data-sitemap-mark="hidden">
        {translate('seo.sitemap.mark.hidden')}
      </span>
    </TipAnchor>
  );
}

/** The marks of a page: built on each visit, not in the sitemap (or hidden from search), set by code. */
function RowMarks({ page, shared }: { readonly page: PageItem; readonly shared: RowTools['shared'] }) {
  const translate = useTranslate();
  const words = wordsOf(page, shared);
  const hidden = page.listed === 'out' || page.compared === 'pages-only';
  const why = page.why === undefined ? '' : ` ${page.why}`;
  return (
    <>
      {page.server === true && (
        <TipAnchor text={translate('pages.rendering.serverRow')} className="sitemap-mark-anchor">
          <span className="sitemap-mark-icon" role="img" aria-label={translate('pages.rendering.serverRow')} tabIndex={0} data-sitemap-mark="server">
            {renderingModeIcon('server', 12)}
          </span>
        </TipAnchor>
      )}
      {hidden && <HiddenMark tip={`${translate('seo.sitemap.notInSitemap')}.${why}`} />}
      {!hidden && page.noindex === true && (
        <TipAnchor text={page.why ?? translate('seo.sitemap.mark.noindex')} className="sitemap-mark-anchor">
          <span className="sitemap-mark-icon" role="img" aria-label={translate('seo.sitemap.mark.noindex')} tabIndex={0} data-sitemap-mark="noindex">
            <HideIcon size={12} />
          </span>
        </TipAnchor>
      )}
      {words !== undefined && (
        <TipAnchor text={page.why} className="sitemap-mark-anchor">
          <span className="sitemap-mark" tabIndex={page.why === undefined ? undefined : 0} data-sitemap-mark={words}>
            {translate(words)}
          </span>
        </TipAnchor>
      )}
    </>
  );
}

/** A small icon button that shows on hover or focus, its meaning in its tip and its accessible name. */
function RowAction(props: {
  readonly label: string;
  readonly tip?: string | undefined;
  readonly icon: ReactNode;
  readonly disabled?: boolean;
  readonly pressed?: boolean | undefined;
  readonly action: string;
  readonly onClick: () => void;
}) {
  return (
    <TipAnchor text={props.tip ?? props.label}>
      <button
        type="button"
        className="seo-icon-button sitemap-action"
        aria-label={props.label}
        aria-pressed={props.pressed}
        disabled={props.disabled === true}
        data-sitemap-action={props.action}
        onClick={props.onClick}
      >
        {props.icon}
      </button>
    </TipAnchor>
  );
}

function CopyAction({ url }: { readonly url: string }) {
  const translate = useTranslate();
  const { state, copy } = useCopy();
  useEffect(() => {
    if (state === 'failed') {
      reportErrorToast(translate('seo.sitemap.copyFailed'));
    }
  }, [state, translate]);
  const copied = state === 'copied';
  return (
    <RowAction
      label={translate(copied ? 'seo.sitemap.copied' : 'seo.sitemap.copyAddress')}
      icon={copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
      action="copy"
      onClick={() => copy(url)}
    />
  );
}

function Twisty(props: { readonly open: boolean; readonly label: string; readonly onToggle: () => void } | { readonly open: undefined }) {
  if (props.open === undefined) {
    return <span className="sitemap-twisty" aria-hidden="true" />;
  }
  return (
    <button type="button" className="sitemap-twisty sitemap-twisty-button" aria-expanded={props.open} aria-label={props.label} onClick={props.onToggle}>
      {props.open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
    </button>
  );
}

function PageCount({ count }: { readonly count: number | undefined }) {
  const translate = useTranslate();
  return (
    <span className="sitemap-badge" data-sitemap-count>
      {count === undefined ? translate('seo.sitemap.routeUnknown') : translate('seo.sitemap.pageCount', { count })}
    </span>
  );
}

/** A row's Hide from sitemap or Show in sitemap action, off with the reason in its tip where it cannot be done here. */
function HideAction({ action, name }: { readonly action: RowHideAction; readonly name: string }) {
  const translate = useTranslate();
  return (
    <RowAction
      label={translate(action.mode === 'hide' ? 'seo.sitemap.exclude' : 'seo.sitemap.include', { name })}
      tip={`${action.label}. ${action.tip}`}
      icon={action.mode === 'hide' ? <HideIcon size={13} /> : <PreviewIcon size={13} />}
      disabled={!action.enabled}
      action={action.mode === 'hide' ? 'leave-out' : 'list'}
      onClick={action.run}
    />
  );
}

// A folder with a page of its own offers both: the page alone, or everything in the folder. One button opens the two,
// each saying what it changes, so the row never carries two eye icons that look alike.
function FolderHideMenu({ row, index, hide }: { readonly row: FolderRow; readonly index: PageItem; readonly hide: HideTool }) {
  const translate = useTranslate();
  const menu = useMenuTrigger();
  const page = hide({ kind: 'page', page: index });
  const folder = hide({ kind: 'folder', row });
  const path = `${row.path}/`;
  const entries: readonly MenuEntry[] = [
    {
      kind: 'item',
      id: 'page',
      icon: page.mode === 'hide' ? <HideIcon size={14} /> : <PreviewIcon size={14} />,
      label: translate(page.mode === 'hide' ? 'seo.sitemap.hidePage' : 'seo.sitemap.showPage'),
      tooltip: page.tip,
      disabled: !page.enabled,
      onSelect: page.run,
    },
    {
      kind: 'item',
      id: 'folder',
      icon: folder.mode === 'hide' ? <HideIcon size={14} /> : <PreviewIcon size={14} />,
      label: translate(folder.mode === 'hide' ? 'seo.sitemap.folderOut' : 'seo.sitemap.folder', { name: path }),
      tooltip: folder.tip,
      disabled: !folder.enabled,
      onSelect: folder.run,
    },
  ];
  const hidden = page.mode === 'show' || folder.mode === 'show';
  return (
    <>
      <TipAnchor text={translate(hidden ? 'seo.sitemap.show' : 'seo.sitemap.hide')}>
        <button
          ref={menu.ref}
          type="button"
          className="seo-icon-button sitemap-action"
          aria-label={translate(hidden ? 'seo.sitemap.show' : 'seo.sitemap.hide')}
          aria-haspopup="menu"
          aria-expanded={menu.open}
          data-sitemap-action="hide-menu"
          onClick={menu.toggle}
        >
          {hidden ? <PreviewIcon size={13} /> : <HideIcon size={13} />}
        </button>
      </TipAnchor>
      <Menu open={menu.open} anchor={menu.anchor} entries={entries} label={path} placement="below-end" widthPxMin={220} onClose={menu.close} />
    </>
  );
}

function FolderActions({ row, tools }: { readonly row: FolderRow; readonly tools: RowTools }) {
  const translate = useTranslate();
  const state = folderState(row.pages);
  const path = `${row.path}/`;
  const index = row.index;
  const { choose, hide } = tools;
  const fact = index === undefined ? undefined : factOf(tools.facts, index);
  const openPage = tools.openPage;
  return (
    <span className="sitemap-actions">
      {fact !== undefined && openPage !== undefined && (
        <RowAction
          label={translate('seo.sitemap.openPage', { name: fact.title })}
          icon={<ArrowRightIcon size={13} />}
          action="open"
          onClick={() => openPage(fact.page)}
        />
      )}
      {index !== undefined && <CopyAction url={index.url} />}
      {hide !== undefined && index !== undefined && <FolderHideMenu row={row} index={index} hide={hide} />}
      {hide !== undefined && index === undefined && <HideAction action={hide({ kind: 'folder', row })} name={path} />}
      {hide === undefined && choose !== undefined && state !== 'unknown' && (
        <RowAction
          label={translate(state === 'out' ? 'seo.sitemap.folder' : 'seo.sitemap.folderOut', { name: path })}
          icon={state === 'out' ? <PreviewIcon size={13} /> : <HideIcon size={13} />}
          action={state === 'out' ? 'list' : 'leave-out'}
          onClick={() => choose.folder(row, state === 'out')}
        />
      )}
    </span>
  );
}

// A folder's row. When the folder has a page of its own (`/services/` and its index page), the row is that page too:
// named by the page's title, its address once, with the page's own actions; there is no child row repeating it.
export function FolderLine(props: { readonly row: FolderRow; readonly open: boolean; readonly onToggle: () => void; readonly tools: RowTools }) {
  const translate = useTranslate();
  const { row, tools } = props;
  const state = folderState(row.pages);
  const path = `${row.path}/`;
  const index = row.index;
  const title = (index === undefined ? undefined : rowTitle(tools.facts, index)) ?? pageFolderDisplayName(splitPath(path).last.replace(/\/$/, ''));
  const out = state === 'out' || index?.listed === 'out';
  return (
    <div
      className={out ? 'sitemap-row sitemap-folder sitemap-out' : 'sitemap-row sitemap-folder'}
      style={indent(row.depth)}
      data-sitemap-folder={row.path}
      data-sitemap-index={index === undefined ? undefined : index.path}
      data-sitemap-state={index?.listed}
    >
      <Twisty open={props.open} label={path} onToggle={props.onToggle} />
      <span className="sitemap-icon" data-sitemap-icon={index === undefined ? 'folder' : 'folder-page'}>
        {props.open ? <FolderOpenIcon size={14} /> : <FolderIcon size={14} />}
      </span>
      <RowName title={title} path={index === undefined ? path : writtenPath(index.url)} tools={tools} />
      <PageCount count={pageTotal(row.pages)} />
      {state === 'out' && <HiddenMark tip={`${translate('seo.sitemap.notInSitemap')}. ${translate('seo.sitemap.why.folder')}`} />}
      {state !== 'out' && index !== undefined && <RowMarks page={index} shared={tools.shared} />}
      <FolderActions row={row} tools={tools} />
    </div>
  );
}

function ChooseAction({ page, tools }: { readonly page: PageItem; readonly tools: RowTools }) {
  const translate = useTranslate();
  const { choose, remove, hide } = tools;
  if (page.origin === 'extra') {
    return remove === undefined ? undefined : (
      <RowAction label={translate('seo.remove', { name: page.url })} icon={<CloseIcon size={12} />} action="remove" onClick={() => remove(page.url)} />
    );
  }
  if (page.compared === 'result-only') {
    return undefined;
  }
  if (hide !== undefined) {
    return <HideAction action={hide({ kind: 'page', page })} name={page.path} />;
  }
  if (choose === undefined || page.listed === 'unknown' || page.compared !== undefined) {
    return undefined;
  }
  const locked = choose.lockedBy(page);
  const tip = locked === undefined ? undefined : translate('seo.sitemap.why.folder');
  return page.listed === 'in' ? (
    <RowAction
      label={translate('seo.sitemap.exclude', { name: page.path })}
      tip={tip}
      icon={<HideIcon size={13} />}
      disabled={locked !== undefined}
      action="leave-out"
      onClick={() => choose.page(page, false)}
    />
  ) : (
    <RowAction
      label={translate('seo.sitemap.include', { name: page.path })}
      tip={tip}
      icon={<PreviewIcon size={13} />}
      disabled={locked !== undefined}
      action="list"
      onClick={() => choose.page(page, true)}
    />
  );
}

function PageActions(props: {
  readonly page: PageItem;
  readonly tools: RowTools;
  readonly details: { readonly open: boolean; readonly toggle: () => void } | undefined;
  /** Starts editing an address added by hand, where those can be changed. */
  readonly onEdit?: (() => void) | undefined;
}) {
  const translate = useTranslate();
  const { page, tools, details, onEdit } = props;
  const fact = page.fromRoute === true || page.origin === 'extra' ? undefined : factOf(tools.facts, page);
  const openPage = tools.openPage;
  return (
    <span className="sitemap-actions">
      {details !== undefined && (
        <RowAction
          label={translate('seo.sitemap.details', { name: page.path })}
          icon={<PencilIcon size={13} />}
          pressed={details.open}
          action="details"
          onClick={details.toggle}
        />
      )}
      {fact !== undefined && openPage !== undefined && (
        <RowAction
          label={translate('seo.sitemap.openPage', { name: fact.title })}
          icon={<ArrowRightIcon size={13} />}
          action="open"
          onClick={() => openPage(fact.page)}
        />
      )}
      {onEdit !== undefined && (
        <RowAction label={translate('seo.sitemap.editAddress', { name: page.url })} icon={<PencilIcon size={13} />} action="edit" onClick={onEdit} />
      )}
      <CopyAction url={page.url} />
      <ChooseAction page={page} tools={tools} />
    </span>
  );
}

function rowClass(page: PageItem, extra: string): string {
  const classes = ['sitemap-row', extra];
  if (page.listed === 'out' || page.compared === 'pages-only') {
    classes.push('sitemap-out');
  }
  return classes.join(' ');
}

// An address added by hand, being changed in place: Enter or leaving the field saves, Escape puts it back.
function AddressEdit({ url, onDone, onSave }: { readonly url: string; readonly onDone: () => void; readonly onSave: (typed: string) => void }) {
  const translate = useTranslate();
  const [text, setText] = useState(url);
  const finish = (): void => {
    onDone();
    if (text.trim() !== url) {
      onSave(text);
    }
  };
  return (
    <input
      type="text"
      className="sitemap-address-edit"
      value={text}
      aria-label={translate('seo.sitemap.editAddress', { name: url })}
      spellCheck={false}
      autoComplete="off"
      autoFocus
      data-sitemap-address-edit
      onChange={(event) => setText(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          finish();
        } else if (event.key === 'Escape') {
          event.stopPropagation();
          onDone();
        }
      }}
    />
  );
}

export function PageLine(props: { readonly row: PageRow; readonly tools: RowTools }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const { page, depth } = props.row;
  const { tools } = props;
  const details = tools.details !== undefined && page.listed === 'in' ? tools.details : undefined;
  const edit = page.origin === 'extra' ? tools.edit : undefined;
  return (
    <>
      <div className={rowClass(page, 'sitemap-page')} style={indent(depth)} data-sitemap-path={page.path} data-sitemap-state={page.listed}>
        <Twisty open={undefined} />
        <LeadIcon icon={rowIcon(page)} />
        {editing && edit !== undefined ? (
          <AddressEdit url={page.url} onDone={() => setEditing(false)} onSave={(typed) => edit(page.url, typed)} />
        ) : (
          <RowName title={rowTitle(tools.facts, page)} path={writtenPath(page.url)} tools={tools} />
        )}
        {page.hints !== undefined && <span className="sitemap-hints">{page.hints}</span>}
        <RowMarks page={page} shared={tools.shared} />
        <PageActions
          page={page}
          tools={tools}
          details={details === undefined ? undefined : { open, toggle: () => setOpen(!open) }}
          onEdit={edit === undefined || editing ? undefined : () => setEditing(true)}
        />
      </div>
      {details !== undefined && open && details(page)}
    </>
  );
}

// A file that makes many pages: the collection it is made from and how many, folded until opened. A search opens
// it onto the pages that match (all of them when its own name does).
export function RouteLine(props: { readonly row: PageRow; readonly tools: RowTools }) {
  const translate = useTranslate();
  const [opened, setOpened] = useState(false);
  const [shownMax, setShownMax] = useState(ROUTE_PAGES_STEP);
  const { page, depth } = props.row;
  const { tools } = props;
  const route = page.route;
  assert(route !== undefined, 'A file that makes many pages says what it makes');
  const wanted = tools.query.trim().toLowerCase();
  const searching = wanted !== '';
  const whole = searching && (route.label.toLowerCase().includes(wanted) || page.path.toLowerCase().includes(wanted));
  const pages = searching && !whole ? route.pages.filter((each) => pageMatches(each, wanted)) : route.pages;
  const open = searching ? pages.length > 0 : opened;
  return (
    <>
      <div
        className={page.listed === 'out' ? 'sitemap-row sitemap-route sitemap-out' : 'sitemap-row sitemap-route'}
        style={indent(depth)}
        data-sitemap-route={page.path}
        data-sitemap-state={page.listed}
      >
        {route.pages.length > 0 ? (
          <Twisty open={open} label={translate('seo.sitemap.routeOpen', { name: route.label })} onToggle={() => setOpened(!opened)} />
        ) : (
          <Twisty open={undefined} />
        )}
        <LeadIcon icon="content" />
        <TipAnchor text={translate('seo.sitemap.routeHelp', { path: page.path })} className="sitemap-route-anchor">
          <span className="sitemap-name" tabIndex={0}>
            <span className="sitemap-last">
              <Marked text={route.label} query={tools.query} />
            </span>
          </span>
        </TipAnchor>
        {page.server === true && <RowMarks page={{ ...page, listed: 'in', why: undefined }} shared={tools.shared} />}
        <PageCount count={route.total} />
        {page.listed === 'out' && <HiddenMark tip={`${translate('seo.sitemap.notInSitemap')}. ${page.why ?? ''}`.trim()} />}
        {tools.hide !== undefined && (
          <span className="sitemap-actions">
            <HideAction action={tools.hide({ kind: 'group', item: page })} name={route.label} />
          </span>
        )}
      </div>
      {open &&
        pages.slice(0, shownMax).map((each) => (
          <div
            key={each.url}
            className={rowClass(each, 'sitemap-route-page')}
            style={indent(depth + 1)}
            data-sitemap-path={each.path}
            data-sitemap-state={each.listed}
          >
            <Twisty open={undefined} />
            <LeadIcon icon={rowIcon(each)} />
            <PathName path={writtenPath(each.url)} query={tools.query} />
            <RowMarks page={each} shared={tools.shared} />
            <PageActions page={each} tools={tools} details={undefined} />
          </div>
        ))}
      {open && pages.length > shownMax && (
        <ShowMore count={Math.min(ROUTE_PAGES_STEP, pages.length - shownMax)} onMore={() => setShownMax(shownMax + ROUTE_PAGES_STEP)} />
      )}
    </>
  );
}

export function ShowMore({ count, onMore }: { readonly count: number; readonly onMore: () => void }) {
  const translate = useTranslate();
  assert(count > 0, 'Show more shows something');
  return (
    <button type="button" className="sitemap-more" data-sitemap-more onClick={onMore}>
      {translate('seo.sitemap.showMore', { count })}
    </button>
  );
}
