// Goal: a data source of any size works (AGENTS.md rule 11), and a project holding a loader file an earlier release
// wrote, which stopped at a fixed number of rows or posts, is recognised so it can be given today's.
// Method: a real folder with table files far past the old bounds (200 files, 6 folders deep, 64 columns, 5,000 rows),
// listed and previewed through the host's functions, with the preview parsed as the panel parses it; then the earlier
// loader texts (test/fixtures/cmsSources/earlierLoaders, as released) against the host's recognition.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sourceStart, tablePreview } from '#dist/electron/content/sources/csvProjectFiles.js';
import { isEarlierLoader } from '#dist/electron/content/sources/sourceSteps.js';
import { parseSourceStart, parseTablePreview } from '#dist/shared/properties/cmsSources/csvSourceContract.js';
import { CSV_LOADER_SOURCE } from '#dist/shared/properties/dataSources/csv/csvLoaderSource.js';
import { REST_LOADER_SOURCE } from '#dist/shared/properties/cmsSources/rest/restLoaderSource.js';

test('every table file is listed, however deep or many, and a large one previews whole', (context) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-large-sources-'));
  context.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const deep = `src/${Array.from({ length: 12 }, (_, index) => `d${index}`).join('/')}`;
  fs.mkdirSync(path.join(project, deep), { recursive: true });
  for (let index = 0; index < 450; index += 1) {
    fs.writeFileSync(path.join(project, deep, `t${index}.csv`), 'a\n1\n');
  }
  const names = Array.from({ length: 300 }, (_, index) => `c${index}`);
  const rows = Array.from({ length: 6_000 }, (_, row) => names.map((_name, column) => (column === 0 ? `r${row}` : 'v')).join(','));
  fs.writeFileSync(path.join(project, 'src/wide.csv'), `${names.join(',')}\n${rows.join('\n')}\n`);
  const listed = parseSourceStart(sourceStart(project, []));
  assert.equal(listed.files.length, 451);
  const preview = parseTablePreview(tablePreview(project, { file: 'src/wide.csv', delimiter: 'detect', header: 'first-row' }));
  assert.ok(preview.kind === 'table');
  assert.equal(preview.rowCount, 6_000);
  assert.equal(preview.columns.length, 300);
  assert.equal(preview.columns.at(-1)?.name, 'c299');
});

test('a loader an earlier release wrote is known; an edited one and today’s are not', () => {
  for (const name of ['table-file', 'rest-json', 'rss-feed']) {
    const file = fileURLToPath(new URL(`../../../fixtures/cmsSources/earlierLoaders/${name}.v1.txt`, import.meta.url));
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(isEarlierLoader(text), true, name);
    assert.equal(isEarlierLoader(`${text}// mine\n`), false, name);
  }
  assert.equal(isEarlierLoader(CSV_LOADER_SOURCE), false);
  assert.equal(isEarlierLoader(REST_LOADER_SOURCE), false);
});
