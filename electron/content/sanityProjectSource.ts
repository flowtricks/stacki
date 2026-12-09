// The Sanity project a site names in its own config files, read without running
// them: a site often writes `projectId: '…'` in astro.config or in its Studio's
// sanity.config / sanity.cli rather than in a .env file. Comments and strings
// are skipped (sanitySource.ts), so a commented-out id does not count. A found
// id is only ever a suggestion matched against the person's own projects.

import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { ownString, walk } from './sanitySource';

// The folders a site keeps its config in (the root, and an embedded Studio), the
// files read there, the longest file read, and the ids kept from one file.
const CONFIG_FOLDERS = ['', 'studio'] as const;
const CONFIG_FILES = [
  'astro.config.mjs',
  'astro.config.ts',
  'astro.config.js',
  'astro.config.mts',
  'astro.config.cjs',
  'sanity.config.ts',
  'sanity.config.js',
  'sanity.config.mjs',
  'sanity.config.tsx',
  'sanity.config.jsx',
  'sanity.cli.ts',
  'sanity.cli.js',
  'sanity.cli.mjs',
] as const;
const CONFIG_BYTES_MAX = 256 * 1024;
const IDS_PER_FILE_MAX = 8;
// Sanity project ids are short lowercase letters and digits; a dataset may also hold `_` and `-`.
const PROJECT_ID = /^[a-z0-9]{1,32}$/;
const PROJECT_ID_KEY = /(?<![\w$])projectId\s*:/y;
const DATASET = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const DATASET_KEY = /(?<![\w$])dataset\s*:/y;

/** The project ids this source text writes as `projectId: '<id>'`, at any depth, in order. */
export function configProjectIds(source: string): readonly string[] {
  return configStrings(source, { key: PROJECT_ID_KEY, name: 'projectId', value: PROJECT_ID });
}

/** The datasets this source text writes as `dataset: '<name>'`, at any depth, in order. */
export function configDatasets(source: string): readonly string[] {
  return configStrings(source, { key: DATASET_KEY, name: 'dataset', value: DATASET });
}

// The string literals one key is given in this source text, each once, in order.
function configStrings(source: string, find: { readonly key: RegExp; readonly name: string; readonly value: RegExp }): readonly string[] {
  const found: string[] = [];
  // A sticky copy of its own, so its position is this read's and the shared pattern is never moved.
  const key = new RegExp(find.key.source, 'y');
  walk(source, (index) => {
    key.lastIndex = index;
    if (key.test(source)) {
      const value = ownString(source.slice(index), find.name);
      if (value !== undefined && find.value.test(value) && !found.includes(value)) {
        found.push(value);
      }
    }
    return found.length < IDS_PER_FILE_MAX;
  });
  assert(found.length <= IDS_PER_FILE_MAX, 'One file gives a bounded number of values');
  return found;
}

/** The first dataset the site's config files name, root files first; unreadable files are skipped. */
export function siteConfigDataset(projectRoot: string): string | undefined {
  assert(path.isAbsolute(projectRoot), 'The project root is an absolute path');
  for (const folder of CONFIG_FOLDERS) {
    for (const name of CONFIG_FILES) {
      const dataset = configDatasets(readConfig(path.join(projectRoot, folder, name)))[0];
      if (dataset !== undefined) {
        return dataset;
      }
    }
  }
  return undefined;
}

/** The project ids the site's config files name, root files first; unreadable files are skipped. */
export function siteConfigProjectIds(projectRoot: string): readonly string[] {
  assert(path.isAbsolute(projectRoot), 'The project root is an absolute path');
  const ids: string[] = [];
  for (const folder of CONFIG_FOLDERS) {
    for (const name of CONFIG_FILES) {
      for (const id of configProjectIds(readConfig(path.join(projectRoot, folder, name)))) {
        if (!ids.includes(id)) {
          ids.push(id);
        }
      }
    }
  }
  assert(ids.length <= CONFIG_FOLDERS.length * CONFIG_FILES.length * IDS_PER_FILE_MAX, 'The site gives a bounded number of ids');
  return ids;
}

// A config file's text, or nothing when it is missing, unreadable or too long.
function readConfig(file: string): string {
  try {
    if (fs.statSync(file).size > CONFIG_BYTES_MAX) {
      return '';
    }
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}
