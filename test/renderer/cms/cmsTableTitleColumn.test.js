// Goal: a CMS table never shows an entry's name twice. A collection with its own name field (`name`, `title`, or the
// other keys entries are named by, entryTitle.ts) shows that field as its title column, in place of the built-in
// Name column; a collection without one keeps the Name column, as before. The bug this holds shut: an Astro content
// collection with a `name` field showed Name and then name, the same words side by side.
// Method: the pure parts are bundled for Node and called with schemas written here: remoteTitleColumn (connected
// sources and Astro content collections), localTitleColumn (data files) and shownColumns, which lays the columns
// out. Each case reads the column keys a person would see, and the negative space: a choice, an image path or
// formatted text named `name` is not a title, and a collection with no name field still leads with Name.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/cms-table-title-column.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: [
      `export { remoteTitleColumn } from './src/features/cms/table/remote/RemoteCmsTable.tsx';`,
      `export { localTitleColumn } from './src/features/cms/table/local/LocalCmsTable.tsx';`,
      `export { shownColumns, NAME_COLUMN } from './src/features/cms/table/tableColumns.ts';`,
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty', '.svg': 'text' },
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
  logLevel: 'silent',
});
const { remoteTitleColumn, localTitleColumn, shownColumns, NAME_COLUMN } = require(output);

const text = (name, extra = {}) => ({ name, title: name, description: '', required: false, rules: [], type: { kind: 'string', options: [], ...extra } });
const other = (name, type) => ({ name, title: name, description: '', required: false, rules: [], type });
const column = (key) => ({ key, label: key, icon: undefined, required: false, unique: false, widthPx: 120, align: 'start', kind: 'text', options: [] });
const NAME = column(NAME_COLUMN);
const keysShown = (fields, titleColumn) => shownColumns({ columns: fields.map(column), titleColumn }, NAME).map((each) => each.key);

test('a connected collection with its own name field shows it as the title column, once', () => {
  const fields = [text('species'), text('name'), other('age', { kind: 'number', options: [] })];
  const title = remoteTitleColumn(fields);
  assert.equal(title, 'name');
  assert.deepEqual(
    keysShown(
      fields.map((field) => field.name),
      title,
    ),
    ['name', 'species', 'age'],
    'name leads, no Name column',
  );
});

test('the title column follows the order entries are named by: title before name', () => {
  assert.equal(remoteTitleColumn([text('name'), text('title')]), 'title');
  assert.equal(remoteTitleColumn([text('heading'), text('summary')]), 'heading');
});

test('a collection without a name field keeps the Name column', () => {
  const fields = [text('species'), other('age', { kind: 'number', options: [] })];
  const title = remoteTitleColumn(fields);
  assert.equal(title, undefined);
  assert.deepEqual(
    keysShown(
      fields.map((field) => field.name),
      title,
    ),
    [NAME_COLUMN, 'species', 'age'],
  );
});

test('a name that is not plain text is not the title: a choice, an image path, formatted text or a reference', () => {
  assert.equal(remoteTitleColumn([text('name', { options: [{ value: 'a', title: 'A' }] })]), undefined);
  assert.equal(remoteTitleColumn([text('title', { asset: 'image' })]), undefined);
  assert.equal(remoteTitleColumn([text('title', { format: 'markdown' })]), undefined);
  assert.equal(remoteTitleColumn([other('name', { kind: 'reference', to: ['person'] })]), undefined);
  assert.equal(remoteTitleColumn([]), undefined);
});

test('a data file names its items by its own name field too, and without one keeps Name', () => {
  assert.equal(localTitleColumn([column('slug'), column('name')]), 'name');
  assert.equal(localTitleColumn([column('title'), column('name')]), 'name', 'data files read name first, as titleOf does');
  assert.equal(localTitleColumn([column('slug'), column('price')]), undefined);
  assert.deepEqual(keysShown(['slug', 'name'], 'name'), ['name', 'slug']);
  assert.deepEqual(keysShown(['slug', 'price'], undefined), [NAME_COLUMN, 'slug', 'price']);
});
