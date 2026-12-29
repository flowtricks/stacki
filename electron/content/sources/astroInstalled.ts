// The Astro version a project runs, read from the package.json of its own astro or the one its workspace installed at
// the root (npm, Yarn and Bun hoist it there), for the version rules in shared/properties/cmsSources/astroSupport.ts.
// Undefined when there is no install yet: callers then keep their version-neutral behaviour.
import fs from 'node:fs';
import path from 'node:path';

import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { parseAstroVersion, type AstroVersion } from '../../../shared/properties/cmsSources/astroSupport';
import { astroManifestPath } from '../../lib/installFolders';

const MANIFEST_BYTES_MAX = 256 * 1024;

export function installedAstroVersion(projectPath: string): AstroVersion | undefined {
  assert(path.isAbsolute(projectPath), 'An Astro version is read from a project by its full path');
  const file = astroManifestPath(projectPath);
  if (file === undefined) {
    return undefined;
  }
  let text: string;
  try {
    if (fs.statSync(file).size > MANIFEST_BYTES_MAX) {
      return undefined;
    }
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    return undefined;
  }
  return parseAstroVersion(toRecord(manifest)?.['version']);
}
