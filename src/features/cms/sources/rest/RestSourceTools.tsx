// A REST API source's controls in its read-only table's header: Refresh (its tooltip: the last fetch; off in Studio,
// where a key in `.env` cannot be read, and its tooltip says so) and the source's menu (RestSourceMenu.tsx).
import { assert } from '../../../../../shared/core/assert';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import type { RefreshTarget } from '../sourceRefresh';
import { SourceRefreshButton } from '../SourceStatus';
import { useSourceRefresh } from '../useSourceRefresh';
import { restSourcesAvailable } from './restBridge';
import { RestSourceMenu } from './RestSourceMenu';

export function RestSourceTools(props: { readonly projectPath: string; readonly collection: string; readonly refresh: RefreshTarget }) {
  const translate = useTranslate();
  assert(props.refresh.kind === 'rest-api', 'REST controls draw for a REST source');
  const control = useSourceRefresh(props.refresh);
  const unavailable = restSourcesAvailable() ? undefined : translate('cmsRest.refresh.desktopOnly');
  return (
    <>
      <SourceRefreshButton kind="rest-api" control={control} unavailable={unavailable} />
      <RestSourceMenu projectPath={props.projectPath} collection={props.collection} />
    </>
  );
}
