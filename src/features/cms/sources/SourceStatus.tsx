// The read-only table's two quiet controls in its header: a Read-only marker whose tooltip says why in one sentence,
// and Refresh, whose tooltip says when the rows were last fetched. Nothing here adds a paragraph to the panel:
// explanations are tooltips and outcomes are toasts (useSourceRefresh.ts).
import { assert } from '../../../../shared/core/assert';
import type { ReadOnlyReason } from '../../../../shared/properties/cmsSources/collectionSource';
import type { Translator } from '../../../lib/i18n/localeContext';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { LockIcon } from '../../../ui/Icons';
import type { TableAccess } from '../table/tableTypes';
// Loaded for its effect: every kind registers its header controls before a table asks for them.
import './addSource/registeredSteps';
import { SourceRefreshButton } from './SourceRefreshButton';
import { sourceToolsOf } from './sourceToolsRegistry';
import { useSourceRefresh } from './useSourceRefresh';
import './sourceStatus.css';

export { refreshTooltip, SourceRefreshButton } from './SourceRefreshButton';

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

/** A read-only table's header controls: why (a tooltip on the marker) and Refresh (its tooltip: the last fetch). */
export function ReadOnlyTools(props: { readonly access: Extract<TableAccess, { readonly kind: 'read' }> }) {
  const Tools = sourceToolsOf(props.access.refresh.kind);
  return (
    <>
      <ReadOnlyBadge reason={props.access.reason} errored={props.access.errored} />
      {Tools === undefined ? <PlainRefresh refresh={props.access.refresh} /> : <Tools refresh={props.access.refresh} />}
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
    <span className={`cms-source-read-only${props.errored ? ' is-errored' : ''}`} data-tooltip={props.reason} aria-label={props.reason} role="img">
      <LockIcon size={12} />
      <span className="cms-source-read-only-label">{translate('cmsSources.readOnly.label')}</span>
    </span>
  );
}
