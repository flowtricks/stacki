// Goal: Studio's binding picker, which reads collections and entries from the project's files (useFileCollections in
// src/app/state/projectSources.ts), follows the CMS as Desktop's does: a new collection, a new field and a removed
// collection show when the CMS says its files changed, a failed read changes nothing, and one change reads each
// collection's entries once however many of them are shown.
// Method: the real hook in a jsdom component, over a stand-in for the CMS transport's calls whose files the test edits.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/file-collections');
fs.mkdirSync(directory, { recursive: true });
buildSync({
  entryPoints: [repoPath('src/app/state/projectSources.ts')],
  outfile: path.join(directory, 'hook.js'),
  bundle: true,
  format: 'cjs',
  platform: 'node',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
global.window = dom.window;
global.document = dom.window.document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;

const files = { schema: undefined, config: undefined, entries: {}, fail: false, entryReads: 0 };
const listeners = new Set();
const collection = (name) => ({
  name,
  editable: true,
  loader: { kind: 'glob', base: `src/content/${name}` },
  hasSchema: true,
  schema: files.schema,
  freeform: false,
  count: files.entries[name].length,
});
window.avb = {
  onCmsChanged: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  contentCollections: async () =>
    files.config === undefined
      ? { collections: Object.keys(files.entries).map(collection), covered: { files: [], dirs: [] } }
      : { collections: [], error: files.config },
  contentEntries: async ({ name }) => {
    files.entryReads += 1;
    if (files.fail) {
      throw new Error('disk');
    }
    return { collection: { name }, entries: files.entries[name], readOnly: false };
  },
};
const { useFileCollections } = require(path.join(directory, 'hook.js'));

const entry = (id, data) => ({ id, title: id, locator: [], file: `src/content/blog/${id}.md`, data, body: '', format: 'yaml' });

test('collections and fields follow the files without a reload', async () => {
  let shown;
  function Probe() {
    shown = useFileCollections('/studio');
    return React.createElement('i');
  }
  const root = createRoot(document.getElementById('root'));
  files.entries = { blog: [entry('a', { title: 'A' }), entry('b', { title: 'B' })] };
  await act(async () => root.render(React.createElement(Probe)));
  const changed = () => act(async () => listeners.forEach((listener) => listener()));
  assert.deepEqual(shown.collections, [{ name: 'blog', count: 2 }]);
  await act(async () => {
    shown.requestSample('blog');
    shown.requestSample('blog', 1);
  });
  assert.deepEqual(shown.samples['blog']?.data, { title: 'A' });
  assert.deepEqual(shown.samples['blog[1]'], { id: 'b', collection: 'blog', data: { title: 'B' } });

  files.entries = { blog: [entry('a', { title: 'A', subtitle: 'New' }), entry('b', { title: 'B', subtitle: 'New' })], news: [] };
  files.entryReads = 0;
  await changed();
  assert.deepEqual(shown.samples['blog']?.data, { title: 'A', subtitle: 'New' });
  assert.deepEqual(shown.samples['blog[1]']?.data, { title: 'B', subtitle: 'New' });
  assert.equal(files.entryReads, 1, 'both entries come from one read');
  assert.deepEqual(
    shown.collections.map((listed) => listed.name),
    ['blog', 'news'],
  );

  // Studio lists a field only the schema names, as Desktop does.
  assert.equal(shown.collections[1].fields, undefined);
  files.schema = { type: 'object', properties: { kicker: { type: 'string' } } };
  await changed();
  assert.deepEqual(
    shown.collections[1].fields.map((field) => field.key),
    ['kicker'],
  );
  files.schema = undefined;

  files.fail = true;
  files.config = 'Unexpected token';
  await changed();
  assert.deepEqual(shown.samples['blog']?.data, { title: 'A', subtitle: 'New' }, 'a failed read keeps the sample');
  assert.equal(shown.collections.length, 2, 'and a config that does not load keeps the list');

  files.fail = false;
  files.config = undefined;
  files.entries = { news: [entry('n', { headline: 'N' })] };
  await changed();
  assert.deepEqual(shown.samples, {}, 'a removed collection’s entries go');
  assert.deepEqual(shown.collections, [{ name: 'news', count: 1 }]);
  await act(async () => root.unmount());
  assert.equal(listeners.size, 0);
});
