// One web kind's place in the CMS panel, registered the same way for a sheet link, an API and a feed: its Add source
// step (off in Studio, and wherever this window cannot fetch, with a tooltip saying it works in Stacki Desktop) and
// its read-only table's header (WebSourceTools.tsx). Called once per kind from addSource/registeredSteps.ts.
import type { ComponentType } from 'react';
import { assert } from '../../../../../shared/core/assert';
import type { CmsSourceKind } from '../../../../../shared/properties/cmsSources/sourceKinds';
import { registerSourceStep, type KindStepProps } from '../addSource/sourceSteps';
import type { RefreshTarget } from '../sourceRefresh';
import { registerSourceTools } from '../sourceToolsRegistry';
import { webSourceUnavailable, type WebSourceActions, type WebSourceKind } from './WebSourceMenu';
import { WebSourceTools } from './WebSourceTools';

// The kinds registered in this window, so the collection's settings can open the same Remove source dialog.
const registered = new Map<WebSourceKind, WebSourceActions>();

/** A registered web kind's actions; undefined for every other kind. */
export function webSourceActionsOf(kind: CmsSourceKind | undefined): WebSourceActions | undefined {
  switch (kind) {
    case 'sheet-link':
    case 'rest-api':
    case 'rss-feed':
      return registered.get(kind);
    case 'content-collection':
    case 'data-file':
    case 'connected-cms':
    case 'code-loader':
    case 'csv-file':
    case undefined:
      return undefined;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function registerWebSource(step: ComponentType<KindStepProps>, actions: WebSourceActions): void {
  assert(actions.change.label.length > 0, 'A web source names its change in the menu');
  registerSourceStep(actions.kind, step, () => webSourceUnavailable(actions));
  const Tools = (props: { readonly refresh: RefreshTarget }) => <WebSourceTools refresh={props.refresh} actions={actions} />;
  Tools.displayName = `WebSourceTools(${actions.kind})`;
  registerSourceTools(actions.kind, Tools);
  registered.set(actions.kind, actions);
  assert(registered.size <= 3, 'Three web kinds share this header');
}
