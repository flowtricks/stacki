// The Astro version a project has installed, read from its `node_modules/astro/package.json`, for the version rules
// in shared/properties/cmsSources/astroSupport.ts. Undefined when Astro is not installed in the project itself (a
// workspace root install, or no install yet): callers then keep their version-neutral behaviour.
import fs from 'node:fs';
import path from 'node:path';

import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { parseAstroVersion, type AstroVersion } from '../../../shared/properties/cmsSources/astroSupport';

const MANIFEST_BYTES_MAX = 256 * 1024;

export function installedAstroVersion(projectPath: string): AstroVersion | undefined {
  assert(path.isAbsolute(projectPath), 'An Astro version is read from a project by its full path');
  const file = path.join(projectPath, 'node_modules', 'astro', 'package.json');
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
