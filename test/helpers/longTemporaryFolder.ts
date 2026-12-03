// A temporary folder named by its long, real path, for suites that run a real Astro (or Vite) in it.
// Why: on Windows the temporary directory is often an 8.3 short name (GitHub's runners give
// `C:\Users\RUNNER~1\AppData\Local\Temp`). `fs.realpathSync` keeps that short name; `fs.realpathSync.native`, which
// Vite uses for every module id, expands it to `C:\Users\runneradmin\...`. Astro keys its pages by the root it was
// started in, so a site started in the short form has page ids that never match Vite's module ids, and Astro
// silently attaches no stylesheet to any page. Desktop opens projects through `realpathSync.native` (folderOpen.ts),
// so a test site must be named the same way to build the way a user's does.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** A new folder under the OS temporary directory, named by its native real path. */
export function longTemporaryFolder(prefix: string): string {
  if (prefix.length === 0 || prefix.includes('/') || prefix.includes('\\')) {
    throw new Error(`longTemporaryFolder: expected a plain name prefix, got ${JSON.stringify(prefix)}`);
  }
  const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  if (!path.isAbsolute(folder)) {
    throw new Error(`longTemporaryFolder: expected an absolute path, got ${folder}`);
  }
  return folder;
}
