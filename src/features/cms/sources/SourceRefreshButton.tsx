// Refresh in a read-only table's header, the same button for every source kind: its tooltip says when the rows were
// last fetched (a web source) or where they live (a local one). Where Refresh cannot run in this window (Studio, or a
// preload without a source's channel) it is off, and its tooltip adds why; a disabled button takes no pointer, so that
// tooltip sits on a wrapper (TipAnchor) rather than in the button's own title.
import type { CmsSourceKind } from '../../../../shared/properties/cmsSources/sourceKinds';
import { sourceDescriptor } from '../../../../shared/properties/cmsSources/sourceKinds';
import type { Translator } from '../../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../../lib/i18n/useTranslate';
import { RefreshIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import { relativeTime } from '../remoteTime';
import type { RefreshState, SourceRefreshControl } from './useSourceRefresh';

export function SourceRefreshButton(props: {
  readonly kind: CmsSourceKind;
  readonly control: SourceRefreshControl;
  /** Why Refresh cannot run in this window (a web source in Studio): the button is off and its tooltip says why. */
  readonly unavailable?: string | undefined;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const fetched = refreshTooltip(props.kind, props.control.state, translate, (iso) => relativeTime(iso, Date.now(), { translate, format }));
  const { state } = props.control;
  const className = `ghost cms-source-refresh${state.kind === 'stale' ? ' is-stale' : ''}${state.kind === 'running' ? ' is-running' : ''}`;
  if (props.unavailable !== undefined) {
    const tooltip = `${fetched}. ${props.unavailable}`;
    return (
      <TipAnchor text={tooltip}>
        <button type="button" className={className} aria-label={`${translate('cmsSources.refresh.action')}. ${tooltip}`} disabled>
          <RefreshIcon size={12} />
        </button>
      </TipAnchor>
    );
  }
  return (
    <button
      type="button"
      className={className}
      data-tooltip={fetched}
      aria-label={`${translate('cmsSources.refresh.action')}. ${fetched}`}
      aria-busy={state.kind === 'running'}
      disabled={state.kind === 'running'}
      onClick={props.control.run}
    >
      <RefreshIcon size={12} />
    </button>
  );
}

/** The Refresh button's tooltip: the last fetch for a web source, where the rows live for a local one. */
export function refreshTooltip(kind: CmsSourceKind, state: RefreshState, translate: Translator, timeOf: (iso: string) => string): string {
  if (state.kind === 'running') {
    return translate('cmsSources.refresh.running');
  }
  const time = state.fetchedAtMs === undefined ? undefined : timeOf(new Date(state.fetchedAtMs).toISOString());
  if (state.kind === 'stale') {
    return time === undefined ? translate('cmsSources.refresh.failed') : translate('cmsSources.refresh.stale', { time });
  }
  if (!sourceDescriptor(kind).capabilities.refreshable) {
    return translate('cmsSources.refresh.local');
  }
  return time === undefined ? translate('cmsSources.refresh.never') : translate('cmsSources.refresh.updated', { time });
}
