// The source kinds whose Add source step is built, registered once when the CMS panel loads the menu. A later stage
// adds one line here for its kind (sheet link, API, feed); until then the menu does not offer it.
import { canFetchWebSources } from '../../../../ipc/editorEnvironment';
import { CsvSourceStep } from '../csv/CsvSourceStep';
import { FeedSourceStep } from '../feed/FeedSourceStep';
import { registeredKinds, registerSourceStep } from './sourceSteps';

if (!registeredKinds().includes('csv-file')) {
  registerSourceStep('csv-file', CsvSourceStep);
}

// A feed is fetched on the host, which only Desktop's main process may do: Studio shows feed sources, never adds one.
if (canFetchWebSources && !registeredKinds().includes('rss-feed')) {
  registerSourceStep('rss-feed', FeedSourceStep);
}

export { registeredKinds };
