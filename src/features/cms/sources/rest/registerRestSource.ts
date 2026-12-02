// The "API (JSON link)" kind's place in the CMS panel: its Add source step (off with a tooltip where this window
// cannot reach `.env`, as in Studio) and its read-only table's header controls. Called once from
// addSource/registeredSteps.ts.
import { registerSourceStep } from '../addSource/sourceSteps';
import { registerSourceTools } from '../SourceStatus';
import { restSourcesAvailable } from './restBridge';
import { RestSourceStep } from './RestSourceStep';
import { RestSourceTools } from './RestSourceTools';

export function registerRestSource(): void {
  registerSourceStep('rest-api', RestSourceStep, () => (restSourcesAvailable() ? undefined : 'cmsRest.step.desktopOnly'));
  registerSourceTools('rest-api', RestSourceTools);
}
