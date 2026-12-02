// Writes the feed loader's generated module (shared/properties/generated/feedLoaderSource.ts) from the feed reader's
// core files, so the text Stacki writes into a site is the code Stacki itself reads feeds with
// (scripts/build/feedLoaderSource.mts). test/shared/properties/dataSources/feed/feedLoaderParity.test.ts fails when the
// module is stale, so the two cannot drift.
// Usage:
// `node scripts/build/feedLoader.mts` writes the module, and with `--check` exits 1 when it is stale.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FEED_CORE_FILES, feedLoaderModule, feedLoaderText } from './feedLoaderSource.mts';

const TARGET = fileURLToPath(new URL('../../shared/properties/generated/feedLoaderSource.ts', import.meta.url));

function read(path: string): string {
  return readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8');
}

const expected = feedLoaderModule(feedLoaderText(FEED_CORE_FILES.map(read)));
if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(TARGET, 'utf8');
  } catch {
    current = '';
  }
  if (current !== expected) {
    console.error('shared/properties/generated/feedLoaderSource.ts is stale: run node scripts/build/feedLoader.mts');
    process.exit(1);
  }
} else {
  writeFileSync(TARGET, expected);
}
