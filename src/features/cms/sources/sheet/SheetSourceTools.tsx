// A sheet source's controls in its read-only table's header: Refresh (its tooltip: when the rows were last fetched),
// a quiet "Not updated" tag when the last attempt failed (its tooltip says since when the rows are from), and the
// sheet's menu: Open in Google Sheets (or Open link, for a plain CSV link; the system browser, https only), Replace
// link…, and Remove source (the saved copy stays). In Studio, which does not fetch, Refresh is off and its tooltip
// says it is in Stacki Desktop. Nothing here adds a paragraph: explanations are tooltips, outcomes are toasts.
import { useState } from 'react';
import { assert } from '../../../../../shared/core/assert';
import type { SheetStatus } from '../../../../../shared/properties/cmsSources/sheet/sheetSourceContract';
import { openSheetInBrowser } from '../../../../ipc/sheetSource';
import type { Translator } from '../../../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../../../ui/errorNotices';
import { ExternalIcon, MoreIcon, RefreshIcon, ReplaceIcon, TrashIcon } from '../../../../ui/Icons';
import Menu, { useMenuTrigger, type MenuEntry } from '../../../../ui/Menu';
import TipAnchor from '../../../../ui/TipAnchor';
import { relativeTime } from '../../remoteTime';
import { labelize } from '../../cmsSchema';
import { RemoveSourceDialog } from '../RemoveSourceDialog';
import { SourceRefreshButton, refreshTooltip } from '../SourceStatus';
import { ReplaceLinkDialog } from './ReplaceLinkDialog';
import { useSheetRefresh } from './useSheetRefresh';
import './sheetTools.css';

export function SheetSourceTools(props: { readonly projectPath: string; readonly collection: string }) {
  const translate = useTranslate();
  const format = useFormat();
  const control = useSheetRefresh(props);
  const [dialog, setDialog] = useState<'replace' | 'remove' | undefined>(undefined);
  const { status } = control;
  const timeOf = (ms: number) => relativeTime(new Date(ms).toISOString(), Date.now(), { translate, format });
  return (
    <>
      {control.state.kind === 'stale' && (
        <TipAnchor text={staleText(control.state.fetchedAtMs, translate, timeOf)} className="sheet-stale-tag">
          {translate('cmsSheet.refresh.staleTag')}
        </TipAnchor>
      )}
      {status?.refresh === 'desktop' ? (
        <TipAnchor text={translate('cmsSheet.refresh.desktopTip')}>
          <button type="button" className="ghost cms-source-refresh" aria-label={translate('cmsSources.refresh.action')} disabled>
            <RefreshIcon size={12} />
          </button>
        </TipAnchor>
      ) : (
        <SourceRefreshButton kind="sheet-link" control={control} />
      )}
      <SheetMenu status={status} onReplace={() => setDialog('replace')} onRemove={() => setDialog('remove')} />
      {dialog === 'replace' && <ReplaceLinkDialog projectPath={props.projectPath} collection={props.collection} onClose={() => setDialog(undefined)} />}
      {dialog === 'remove' && (
        <RemoveSourceDialog
          projectPath={props.projectPath}
          collection={props.collection}
          label={labelize(props.collection)}
          onRemoved={() => setDialog(undefined)}
          onClose={() => setDialog(undefined)}
        />
      )}
    </>
  );
}

function SheetMenu(props: { readonly status: SheetStatus | undefined; readonly onReplace: () => void; readonly onRemove: () => void }) {
  const translate = useTranslate();
  const menu = useMenuTrigger();
  const link = props.status?.link;
  const entries: MenuEntry[] = [
    {
      kind: 'item',
      id: 'open',
      icon: <ExternalIcon size={14} />,
      label: translate(link?.kind === 'csv-link' ? 'cmsSheet.menu.openLink' : 'cmsSheet.menu.openGoogle'),
      disabled: link === undefined,
      onSelect: () => {
        if (link !== undefined) {
          openSheetInBrowser(link.openUrl).catch((error: unknown) => reportErrorToast(String(error)));
        }
      },
    },
    { kind: 'item', id: 'replace', icon: <ReplaceIcon size={14} />, label: translate('cmsSheet.menu.replace'), onSelect: props.onReplace },
    { kind: 'item', id: 'remove', icon: <TrashIcon size={14} />, label: translate('cmsSources.remove.action'), onSelect: props.onRemove },
  ];
  return (
    <>
      <button
        ref={menu.ref}
        type="button"
        className="ghost cms-source-refresh"
        title={translate('cmsSheet.menu.label')}
        aria-label={translate('cmsSheet.menu.label')}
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
        label={translate('cmsSheet.menu.label')}
        placement="below-end"
        widthPxMin={200}
        onClose={menu.close}
      />
    </>
  );
}

/** The stale tag's tooltip: since when the rows shown are, or that the last update failed. */
export function staleText(fetchedAtMs: number | undefined, translate: Translator, timeOf: (ms: number) => string): string {
  const text = refreshTooltip('sheet-link', { kind: 'stale', fetchedAtMs }, translate, (iso) => timeOf(Date.parse(iso)));
  assert(text.length > 0, 'A stale tag explains itself');
  return text;
}
