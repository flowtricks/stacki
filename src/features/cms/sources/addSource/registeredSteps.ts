// The source kinds whose Add source step is built, registered once when the CMS panel loads the menu. A later stage
// adds one line here for its kind (sheet link, API, feed); until then the menu does not offer it.
import { CsvSourceStep } from '../csv/CsvSourceStep';
import { registerSheetSource } from '../sheet/registerSheetSource';
import { registeredKinds, registerSourceStep } from './sourceSteps';

if (!registeredKinds().includes('csv-file')) {
  registerSourceStep('csv-file', CsvSourceStep);
}
if (!registeredKinds().includes('sheet-link')) {
  registerSheetSource();
}

export { registeredKinds };
