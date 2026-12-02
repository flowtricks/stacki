// A feed source's menu in its table header: Open feed in browser (the system browser, https only), Replace link…
// (Desktop, for people who may change sources), and Remove source. Each change opens its own dialog with Review
// changes; nothing is written from the menu itself.
import { useState } from 'react';
import { assert } from '../../../../../shared/core/assert';
import type { WebSourceInfo } from '../../../../../shared/properties/cmsSources/collectionSource';
import { canChangeSources } from '../../../../../shared/properties/cmsSources/sourcePermissions';
import { openExternalURL } from '../../../../ipc/appBridge';
import { canFetchWebSources } from '../../../../ipc/editorEnvironment';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import { useCurrentRole } from '../../../../lib/useCurrentRole';
import { reportErrorToast } from '../../../../ui/errorNotices';
import { ExternalIcon, LinkIcon, MoreIcon, TrashIcon } from '../../../../ui/Icons';
import Menu, { useMenuTrigger, type MenuEntry } from '../../../../ui/Menu';
import { RemoveSourceDialog } from '../RemoveSourceDialog';
import { ReplaceFeedDialog } from './ReplaceFeedDialog';

type Open = 'none' | 'replace' | 'remove';

export function FeedSourceMenu(props: { readonly projectPath: string; readonly collection: string; readonly web: WebSourceInfo }) {
  const translate = useTranslate();
  const role = useCurrentRole();
  const menu = useMenuTrigger();
  const [open, setOpen] = useState<Open>('none');
  assert(props.web.url.startsWith('https://'), 'A feed source opens an https address');
  const changes = canChangeSources(role);
  const entries: MenuEntry[] = [
    {
      kind: 'item',
      id: 'open',
      icon: <ExternalIcon size={13} />,
      label: translate('cmsFeed.menu.open'),
      onSelect: () => {
        openExternalURL(props.web.url).catch((error: unknown) => reportErrorToast(String(error)));
      },
    },
    ...(canFetchWebSources && changes
      ? [
          {
            kind: 'item',
            id: 'replace',
            icon: <LinkIcon size={13} />,
            label: translate('cmsFeed.menu.replace'),
            onSelect: () => setOpen('replace'),
          } satisfies MenuEntry,
        ]
      : []),
    ...(changes
      ? [
          { kind: 'divider', id: 'danger' } satisfies MenuEntry,
          {
            kind: 'item',
            id: 'remove',
            icon: <TrashIcon size={13} />,
            label: translate('cmsFeed.menu.remove'),
            onSelect: () => setOpen('remove'),
          } satisfies MenuEntry,
        ]
      : []),
  ];
  return (
    <>
      <button
        ref={menu.ref}
        type="button"
        className="ghost cms-source-menu"
        title={translate('cmsFeed.menu.label')}
        aria-label={translate('cmsFeed.menu.label')}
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
        label={translate('cmsFeed.menu.label')}
        placement="below-end"
        widthPxMin={200}
        onClose={menu.close}
      />
      {open === 'replace' && (
        <ReplaceFeedDialog projectPath={props.projectPath} collection={props.collection} url={props.web.url} onClose={() => setOpen('none')} />
      )}
      {open === 'remove' && (
        <RemoveSourceDialog
          projectPath={props.projectPath}
          collection={props.collection}
          label={props.collection}
          tip={translate('cmsFeed.remove.tip')}
          onRemoved={() => setOpen('none')}
          onClose={() => setOpen('none')}
        />
      )}
    </>
  );
}
