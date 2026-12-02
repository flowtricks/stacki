// The "API (JSON link)" kind's place in the CMS panel: its Add source step and its table header, through the one
// registration every web kind shares (web/registerWebSource.tsx). Its key lives in `.env`, read only by Desktop's main
// process over its own channel, so a window without that channel cannot fetch or change it. Called once from
// addSource/registeredSteps.ts.
import { openWebPage } from '../web/openWebPage';
import type { WebSourceActions } from '../web/WebSourceMenu';
import { registerWebSource } from '../web/registerWebSource';
import { EditRestDialog } from './EditRestDialog';
import { RemoveRestSourceDialog } from './RemoveRestSourceDialog';
import { restSourcesAvailable } from './restBridge';
import { RestSourceStep } from './RestSourceStep';

export const REST_ACTIONS: WebSourceActions = {
  kind: 'rest-api',
  // The address alone, never a key: those are added inside the loader from `.env`.
  open: (url) => ({ label: 'cmsSources.web.openLink', url }),
  openInBrowser: openWebPage,
  change: { label: 'cmsRest.menu.edit', Dialog: EditRestDialog },
  Remove: RemoveRestSourceDialog,
  unavailable: () => (restSourcesAvailable() ? undefined : 'cmsSources.web.desktopOnly'),
};

export function registerRestSource(): void {
  registerWebSource(RestSourceStep, REST_ACTIONS);
}
