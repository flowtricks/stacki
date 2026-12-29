// The Astro a project has installed. In its own small module because the asset listing, the site settings and the font
// scan all ask, and Studio takes the listing without the rest.
import * as fs from 'node:fs';
import { astroManifestPath } from './installFolders';

/** The version of the Astro this project runs, its own or its workspace's, read from its package file; a linked install is read where it lives. */
export function installedAstro(root: string): string | undefined {
  const manifest = astroManifestPath(root);
  if (manifest === undefined) {
    return undefined;
  }
  try {
    const file = fs.realpathSync(manifest);
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    const version = typeof parsed === 'object' && parsed !== null && 'version' in parsed ? parsed.version : undefined;
    return typeof version === 'string' && /^\d+\.\d+\.\d+[\w.+-]{0,40}$/.test(version) ? version : undefined;
  } catch {
    return undefined;
  }
}
