// The quiet tools of an editor whose file is made by code, under one `⋯` at the end of the status line: Refresh
// (off while the preview is stopped, with the reason in its tip), Start the preview, and Open the code. The one
// action that matters next (the build) and the version shown (the pill) stay on screen; these do not compete.
import type { GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { CodeIcon, MoreIcon, PlayIcon, RefreshIcon } from '../Icons';
import Menu, { useMenuTrigger, type MenuEntry } from '../Menu';
import TipAnchor from '../TipAnchor';
// Beside the header's `{}`, so it wears the `{}`'s box: one size, fill and hover for the row's icon buttons.
import { CODE_BRACE_BOX_CLASS, CODE_BRACE_ICON_PX } from '../CodeBraceButton';
import type { GeneratedView } from './useGenerated';

const ENTRIES_MAX = 3;

/** The menu's rows; empty when there is nothing to offer (hosted Studio has no preview, build or Files). */
export function generatedMenuEntries(
  translate: ReturnType<typeof useTranslate>,
  input: { readonly host: SeoHost; readonly reply: GeneratedReply | undefined; readonly generated: GeneratedView; readonly maker: string | undefined },
): readonly MenuEntry[] {
  const { host, reply, generated, maker } = input;
  const entries: MenuEntry[] = [];
  const stopped = reply !== undefined && reply.served && !reply.running;
  entries.push({
    kind: 'item',
    id: 'refresh',
    icon: <RefreshIcon size={14} />,
    label: translate('seo.generated.refresh'),
    disabled: stopped || generated.refreshing || generated.building,
    ...(stopped ? { tooltip: translate('seo.generated.stopped') } : {}),
    onSelect: generated.refresh,
  });
  const start = host.preview?.start;
  if (stopped && start !== undefined) {
    entries.push({
      kind: 'item',
      id: 'start',
      icon: <PlayIcon size={14} />,
      label: translate('seo.generated.start'),
      tooltip: translate('seo.generated.startHelp'),
      onSelect: start,
    });
  }
  const openFile = host.openFile;
  if (openFile !== undefined && maker !== undefined) {
    entries.push({
      kind: 'item',
      id: 'open-code',
      icon: <CodeIcon size={14} />,
      label: translate('seo.generated.open'),
      tooltip: translate('seo.generated.openHelp', { file: maker }),
      onSelect: () => openFile(maker),
    });
  }
  assert(entries.length <= ENTRIES_MAX, 'Refresh, Start and Open the code at most');
  return entries;
}

export function GeneratedMenu({ entries }: { readonly entries: readonly MenuEntry[] }) {
  const translate = useTranslate();
  const menu = useMenuTrigger();
  if (entries.length === 0) {
    return undefined;
  }
  return (
    <>
      <TipAnchor text={translate('seo.generated.more')}>
        <button
          ref={menu.ref}
          type="button"
          className={CODE_BRACE_BOX_CLASS}
          aria-label={translate('seo.generated.more')}
          aria-haspopup="menu"
          aria-expanded={menu.open}
          data-seo-menu
          onClick={menu.toggle}
        >
          <MoreIcon size={CODE_BRACE_ICON_PX} />
        </button>
      </TipAnchor>
      <Menu
        open={menu.open}
        anchor={menu.anchor}
        entries={entries}
        label={translate('seo.generated.more')}
        placement="below-end"
        widthPxMin={190}
        onClose={menu.close}
      />
    </>
  );
}
