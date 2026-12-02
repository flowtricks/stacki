// The source kinds whose Add source step is built, registered once when the CMS panel loads the menu. Each web kind
// registers its step and its table header through the one shared registration (web/registerWebSource.tsx); in Studio
// their steps are listed, off, with a tooltip that says they work in Stacki Desktop. A kind not listed is not offered.
import { CsvSourceStep } from '../csv/CsvSourceStep';
import { registerFeedSource } from '../feed/registerFeedSource';
import { registerRestSource } from '../rest/registerRestSource';
import { registerSheetSource } from '../sheet/registerSheetSource';
import { registeredKinds, registerSourceStep, sourceStepUnavailable } from './sourceSteps';

if (!registeredKinds().includes('csv-file')) {
  registerSourceStep('csv-file', CsvSourceStep);
}
if (!registeredKinds().includes('sheet-link')) {
  registerSheetSource();
}
if (!registeredKinds().includes('rest-api')) {
  registerRestSource();
}
if (!registeredKinds().includes('rss-feed')) {
  registerFeedSource();
}

export { registeredKinds, sourceStepUnavailable };
