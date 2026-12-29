// The Worker settings a site's cloudflare.config.ts holds, read as text and never run (configReader.ts), for a site
// whose adapter reads that file. The size of the file is bounded only by what a string can hold.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { err, ok, type Result } from '../../../shared/core/result';
import { readCloudflareConfig } from './configReader';
import { CLOUDFLARE_CONFIG } from './siteVersion';

/** In the shape of a Wrangler file; undefined when the site has no such file yet. */
export async function siteCloudflareSettings(root: string): Promise<Result<Readonly<Record<string, unknown>> | undefined, 'unreadable'>> {
  let source: string;
  try {
    source = await readFile(path.join(root, CLOUDFLARE_CONFIG), 'utf8');
  } catch (failure: unknown) {
    const missing = failure instanceof Error && 'code' in failure && failure.code === 'ENOENT';
    return missing ? ok(undefined) : err('unreadable');
  }
  return readCloudflareConfig(source);
}
