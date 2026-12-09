// The last Sanity detection per project, outside the panel's lazy chunk, so the app can read it ahead of the CMS
// panel's first open (panelPrefetch.ts) and the panel draws its Sanity row in its first frame instead of pushing
// the collections down a moment later.
import { createPanelCache, prewarmPanelCache } from '../../../lib/usePanelData';
import type { SanitySite } from '../../../../shared/properties/sanitySite';
import { readSanitySite } from './sanitySiteBridge';

export const sanitySiteCache = createPanelCache<SanitySite>();

/** Reads the project's Sanity detection into the cache the CMS panel opens on. */
export function prewarmSanitySite(projectPath: string): Promise<void> {
  return prewarmPanelCache(sanitySiteCache, projectPath, () => readSanitySite(projectPath));
}
