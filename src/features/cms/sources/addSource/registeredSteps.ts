// The source kinds whose Add source step is built, registered once when the CMS panel loads the menu. Each web kind
// registers its step and its table header controls through its own module; a kind not listed is not offered.
import { CsvSourceStep } from '../csv/CsvSourceStep';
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

export { registeredKinds, sourceStepUnavailable };
