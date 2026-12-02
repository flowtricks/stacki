// The read-only table's two quiet controls in its header: a Read-only marker whose tooltip says why in one sentence,
// and Refresh, whose tooltip says when the rows were last fetched. Nothing here adds a paragraph to the panel:
// explanations are tooltips and outcomes are toasts (useSourceRefresh.ts).
import type { ComponentType } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { ReadOnlyReason } from '../../../../shared/properties/cmsSources/collectionSource';
import { sourceDescriptor, type CmsSourceKind } from '../../../../shared/properties/cmsSources/sourceKinds';
import type { Translator } from '../../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../../lib/i18n/useTranslate';
import { LockIcon, RefreshIcon } from '../../../ui/Icons';
import { relativeTime } from '../remoteTime';
import type { TableAccess } from '../table/tableTypes';
import type { RefreshTarget } from './sourceRefresh';
import { useSourceRefresh, type RefreshState, type SourceRefreshControl } from './useSourceRefresh';
import './sourceStatus.css';

/** Why the table is read-only, as the tooltip and the errored toast say it. */
export function readOnlyText(reason: ReadOnlyReason, detail: string, translate: Translator): string {
  switch (reason) {
    case 'web-source':
      return translate('cmsSources.readOnly.webSource');
    case 'built-by-code':
      return translate('cmsSources.readOnly.builtByCode');
    case 'differs-from-build':
      return translate('cmsSources.readOnly.differsFromBuild');
    case 'parser-failed':
      return translate('cmsSources.readOnly.parserFailed', { detail });
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

/** A kind's own header controls in place of the plain Refresh (a sheet's Refresh, stale tag and menu). */
export type SourceTools = ComponentType<{ readonly projectPath: string; readonly collection: string; readonly refresh: RefreshTarget }>;

// Registered by each kind's module when the CMS panel loads (addSource/registeredSteps.ts), so this file names none.
const kindTools = new Map<CmsSourceKind, SourceTools>();

export function registerSourceTools(kind: CmsSourceKind, tools: SourceTools): void {
  assert(!kindTools.has(kind), `A source kind registers its header controls once: ${kind}`);
  kindTools.set(kind, tools);
}

/** A read-only table's header controls: why (a tooltip on the marker) and Refresh (its tooltip: the last fetch). */
export function ReadOnlyTools(props: { readonly access: Extract<TableAccess, { readonly kind: 'read' }> }) {
  const Tools = kindTools.get(props.access.refresh.kind);
  return (
    <>
      <ReadOnlyBadge reason={props.access.reason} errored={props.access.errored} />
      {Tools === undefined ? (
        <PlainRefresh refresh={props.access.refresh} />
      ) : (
        <Tools projectPath={props.access.refresh.projectPath} collection={props.access.refresh.collection} refresh={props.access.refresh} />
      )}
    </>
  );
}

function PlainRefresh(props: { readonly refresh: Extract<TableAccess, { readonly kind: 'read' }>['refresh'] }) {
  const control = useSourceRefresh(props.refresh);
  return <SourceRefreshButton kind={props.refresh.kind} control={control} />;
}

export function ReadOnlyBadge(props: { readonly reason: string; readonly errored: boolean }) {
  const translate = useTranslate();
  assert(props.reason.length > 0, 'A read-only table says why');
  return (
    <span className={`cms-source-read-only${props.errored ? ' is-errored' : ''}`} title={props.reason} aria-label={props.reason} role="img">
      <LockIcon size={12} />
      <span className="cms-source-read-only-label">{translate('cmsSources.readOnly.label')}</span>
    </span>
  );
}

export function SourceRefreshButton(props: {
  readonly kind: CmsSourceKind;
  readonly control: SourceRefreshControl;
  /** Why Refresh cannot run in this window (an API source in Studio): the button is off and its tooltip says why. */
  readonly unavailable?: string | undefined;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const fetched = refreshTooltip(props.kind, props.control.state, translate, (iso) => relativeTime(iso, Date.now(), { translate, format }));
  const tooltip = props.unavailable === undefined ? fetched : `${fetched}. ${props.unavailable}`;
  const { state } = props.control;
  return (
    <button
      type="button"
      className={`ghost cms-source-refresh${state.kind === 'stale' ? ' is-stale' : ''}${state.kind === 'running' ? ' is-running' : ''}`}
      title={tooltip}
      aria-label={`${translate('cmsSources.refresh.action')}. ${tooltip}`}
      aria-busy={state.kind === 'running'}
      disabled={state.kind === 'running' || props.unavailable !== undefined}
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
