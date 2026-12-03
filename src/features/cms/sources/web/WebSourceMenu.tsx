// Every web source's menu in its table header, laid out the same for each kind: Open (the source's page in the
// system browser, https only), the kind's change (Replace link… for a sheet or a feed, Edit connection… for an API)
// and Remove source…. Changing and removing are offered where this window may write the source's files and its key
// (Desktop) and to a role that may change the CMS's sources; Open is always there. Each change opens its own dialog
// with Review changes; nothing is written from the menu itself.
import { useState, type ComponentType } from 'react';
import { assert } from '../../../../../shared/core/assert';
import type { WebSourceInfo } from '../../../../../shared/properties/cmsSources/collectionSource';
import type { GeneratedSourceKind } from '../../../../../shared/properties/cmsSources/sourceKinds';
import { canChangeSources } from '../../../../../shared/properties/cmsSources/sourcePermissions';
import type { MessageKey } from '../../../../../shared/properties/i18n/messageRef';
import { canFetchWebSources } from '../../../../ipc/editorEnvironment';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import { useCurrentRole } from '../../../../lib/useCurrentRole';
import { reportErrorToast } from '../../../../ui/errorNotices';
import { ExternalIcon, LinkIcon, MoreIcon, TrashIcon } from '../../../../ui/Icons';
import Menu, { useMenuTrigger, type MenuEntry } from '../../../../ui/Menu';

/** The kinds whose rows come from the web and share this header. */
export type WebSourceKind = Extract<GeneratedSourceKind, 'sheet-link' | 'rest-api' | 'rss-feed'>;

/** A dialog the menu opens for one source (`url`: the address it reads, for a dialog that starts from it). */
export type WebSourceDialog = ComponentType<{ readonly projectPath: string; readonly collection: string; readonly url: string; readonly onClose: () => void }>;
/** The kind's Remove source dialog, opened from the header menu and from the collection's settings alike. */
export type WebSourceRemoveDialog = ComponentType<{ readonly projectPath: string; readonly collection: string; readonly onClose: () => void }>;

/** What one web kind puts in the shared header: its menu's words and dialogs, and why it cannot fetch here. */
export interface WebSourceActions {
  readonly kind: WebSourceKind;
  /** The Open row: its words and the https page it opens for the source's address; undefined when there is none. */
  readonly open: (url: string) => { readonly label: MessageKey; readonly url: string } | undefined;
  /** Opens the page in the person's own browser (the host's safe external opener). */
  readonly openInBrowser: (url: string) => Promise<void>;
  readonly change: { readonly label: MessageKey; readonly Dialog: WebSourceDialog };
  readonly Remove: WebSourceRemoveDialog;
  /** Why this window cannot fetch or change the source even in Desktop (a preload without its channel). */
  readonly unavailable?: () => MessageKey | undefined;
}

/** Why the source cannot be fetched or changed in this window, as a catalog key; undefined when it can. */
export function webSourceUnavailable(actions: Pick<WebSourceActions, 'unavailable'>): MessageKey | undefined {
  if (!canFetchWebSources) {
    return 'cmsSources.web.desktopOnly';
  }
  return actions.unavailable?.();
}

type Open = 'none' | 'change' | 'remove';

export function WebSourceMenu(props: {
  readonly projectPath: string;
  readonly collection: string;
  readonly web: WebSourceInfo;
  readonly actions: WebSourceActions;
}) {
  const translate = useTranslate();
  const role = useCurrentRole();
  const menu = useMenuTrigger();
  const [open, setOpen] = useState<Open>('none');
  assert(props.web.url.startsWith('https://'), 'A web source reads an https address');
  const page = props.actions.open(props.web.url);
  const changes = canChangeSources(role) && webSourceUnavailable(props.actions) === undefined;
  const entries: MenuEntry[] = [
    {
      kind: 'item',
      id: 'open',
      icon: <ExternalIcon size={14} />,
      label: translate(page?.label ?? 'cmsSources.web.openLink'),
      disabled: page === undefined,
      onSelect: () => {
        if (page !== undefined) {
          props.actions.openInBrowser(page.url).catch((error: unknown) => reportErrorToast(String(error)));
        }
      },
    },
  ];
  if (changes) {
    entries.push(
      { kind: 'item', id: 'change', icon: <LinkIcon size={14} />, label: translate(props.actions.change.label), onSelect: () => setOpen('change') },
      { kind: 'item', id: 'remove', icon: <TrashIcon size={14} />, label: translate('cmsSources.web.remove'), onSelect: () => setOpen('remove') },
    );
  }
  assert(entries.length <= 3, 'A web source menu has at most three rows');
  const close = () => setOpen('none');
  const { Dialog } = props.actions.change;
  const { Remove } = props.actions;
  return (
    <>
      <button
        ref={menu.ref}
        type="button"
        className="ghost cms-source-refresh"
        data-tooltip={translate('cmsSources.web.menu')}
        aria-label={translate('cmsSources.web.menu')}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        <MoreIcon size={12} />
      </button>
      <Menu
        open={menu.open}
        anchor={menu.anchor}
        entries={entries}
        label={translate('cmsSources.web.menu')}
        placement="below-end"
        widthPxMin={200}
        onClose={menu.close}
      />
      {open === 'change' && <Dialog projectPath={props.projectPath} collection={props.collection} url={props.web.url} onClose={close} />}
      {open === 'remove' && <Remove projectPath={props.projectPath} collection={props.collection} onClose={close} />}
    </>
  );
}
