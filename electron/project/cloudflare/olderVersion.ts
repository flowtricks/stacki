// An older version of a site is previewed on the packages the project has today (preview/previewWorktree.ts). One from
// before the site moved to a Cloudflare adapter that reads cloudflare.config.ts has only its Wrangler file, which that
// adapter stops at, so its checkout is lent today's file: it says what the Worker is, not what the pages hold.
import { constants, copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { adapterVersion, CLOUDFLARE_CONFIG, unmovedWranglerFile } from './siteVersion';

/**
 * Gives the checkout at `site` the project's cloudflare.config.ts where it needs one. The version's own file is never
 * replaced, and moving the checkout to another version takes the lent one away (`git clean`).
 */
export function lendCloudflareConfig(projectPath: string, site: string): void {
  const today = path.join(projectPath, CLOUDFLARE_CONFIG);
  if (unmovedWranglerFile(site, adapterVersion(projectPath)) !== undefined && existsSync(today)) {
    copyFileSync(today, path.join(site, CLOUDFLARE_CONFIG), constants.COPYFILE_EXCL);
  }
}
