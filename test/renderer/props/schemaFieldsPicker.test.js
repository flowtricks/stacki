// Goal: the binding picker lists every field a collection's schema declares, not only those the entry it read fills in,
// and what a pick writes never stops the page when an entry leaves the value out. An empty optional field was missing
// from the picker, and an empty collection said "Reading one entry…" for good.
// Method: schemas in the form the content config is sent in go through the app's own reader (pickerCollections.ts) into
// the data tree, whose rows are read. The real DataPicker is then mounted in jsdom: rows are opened and clicked as a
// person does, and the code each pick hands on is checked, then run against entries with and without the value.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
global.window = dom.window;
global.document = dom.window.document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;
const loadRenderer = require('../../helpers/rendererModule');
const { dataTree } = loadRenderer('src/editor/dataSuggest.ts');
const { pickerCollection } = loadRenderer('src/app/state/pickerCollections.ts');
// The picker shares this file's React, so its bundle leaves React out.
const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'schema-fields-picker.bundle.cjs');
buildSync({
  stdin: { contents: "export { default as DataPicker } from './src/features/props/DataPicker.tsx';", resolveDir: ROOT },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
});
const { DataPicker } = require(output);
const { sourcePath, sourceTree } = loadRenderer('src/features/props/LoopSourcePicker.tsx');
const { writtenListOf, writtenPathOf } = loadRenderer('src/editor/entryFields.ts');
const { isChippable } = loadRenderer('src/features/props/richContentModel.ts');
const { partsFromValue, valueFromParts } = loadRenderer('src/editor/bindings.ts');
const { pureBindingPath } = loadRenderer('src/editor/bindingPath.ts');
const { readConditionalExpression } = loadRenderer('src/editor/conditionalValue.ts');
const { readLoop } = loadRenderer('src/editor/loopQueryRead.ts');
const { parseBoundPath } = loadRenderer('src/editor/boundText.ts');
const { rowFitsOf } = loadRenderer('src/features/props/dataPickerAccepts.ts');

// JSON carries null for a value somebody cleared; our own code never writes one.
const NOTHING = JSON.parse('null');
const text = { type: 'string' };
const SCHEMA = {
  type: 'object',
  required: ['title', 'meta'],
  properties: {
    title: text,
    subtitle: text,
    views: { type: 'number' },
    featured: { type: 'boolean' },
    published: { astroDate: true },
    hero: { type: 'string', astroImage: true },
    author: { type: 'string', astroReference: 'authors' },
    tags: { type: 'array', items: text },
    layout: { type: 'string', default: 'wide' },
    seo: { type: 'object', required: ['title'], properties: { title: text, share: { type: 'object', properties: { image: text } } } },
    meta: { type: 'object', properties: { note: text } },
    gallery: { type: 'array', items: { type: 'object', required: ['caption'], properties: { caption: text, credit: text } } },
  },
};
const listed = (schema, count = 1, name = 'blog', loaderKind = 'glob') => pickerCollection({ name, count, loaderKind, ...(schema && { schema }) });
const entry = (data) => ({ id: 'one', collection: 'blog', data });
const unread = (collection, sample) =>
  dataTree({ frontmatter: '', collections: [collection], collectionSamples: sample === undefined ? {} : { [collection.name]: sample } });

function rowsOf(tree) {
  const pending = [...tree];
  // Grows as it is walked: every row is visited once.
  for (const node of pending) {
    pending.push(...(node.children ?? []));
  }
  return new Map(pending.map((node) => [node.path, node]));
}

test('a new optional field is listed beside the ones the entry fills in, and says it is empty', () => {
  const tree = unread(listed(SCHEMA), entry({ title: 'One', meta: {} }));
  const rows = rowsOf(tree);
  const at = (field) => rows.get(`blogEntries[0].data.${field}`);
  assert.equal(at('title').preview, '"One"');
  assert.equal(at('title').note, undefined);
  assert.equal(at('subtitle').note, 'empty');
  assert.equal(at('subtitle').noteRef.key, 'editor.dataTree.kind.empty');
  assert.deepEqual(
    ['subtitle', 'views', 'featured', 'published', 'hero', 'author', 'tags', 'seo'].map((key) => at(key).kind),
    ['text', 'number', 'boolean', 'date', 'image', 'object', 'list', 'object'],
  );
  assert.equal(rows.get('blogEntries[0].data').preview, '12 fields');
  // Nested ones as a sampled field shows them.
  assert.equal(at('meta.note').note, 'empty');
  assert.equal(at('seo.share.image').kind, 'text');
  assert.equal(at('hero.src').kind, 'image url');
  assert.equal(at('author.id').kind, 'text');
  assert.equal(at('gallery[0].caption').kind, 'text');
  // A field takes only rows of its kind, the empty ones too.
  const fits = rowFitsOf(tree, 'text');
  assert.equal(fits.get(at('subtitle')), 'pick');
  assert.equal(fits.get(at('views')), 'blocked');
});

test('a cleared value keeps the kind its schema gives it, and what an entry holds beyond its schema stays', () => {
  const rows = rowsOf(unread(listed(SCHEMA), entry({ title: 'One', views: NOTHING, seo: { title: 'S', extra: 1 }, extra: 'x' })));
  assert.equal(rows.get('blogEntries[0].data.views').kind, 'number');
  assert.equal(rows.get('blogEntries[0].data.views').note, 'empty');
  assert.equal(rows.get('blogEntries[0].data.seo.extra').preview, '1');
  assert.equal(rows.get('blogEntries[0].data.seo.share').note, 'empty');
  assert.equal(rows.get('blogEntries[0].data.extra').preview, '"x"');
});

test('data the page already holds lists them too: a query, its render, a loop item and a template entry', () => {
  const collections = [listed(SCHEMA)];
  const frontmatter = "const posts = await getCollection('blog');\nconst { post } = Astro.props;";
  const one = entry({ title: 'One' });
  const context = { frontmatter, projectCollections: collections, ancestorHeads: ['posts.map((item) => ('], propsSample: { post: one } };
  for (const read of [{ collectionSamples: { blog: one } }, { valueSamples: { posts: [one] } }]) {
    const rows = rowsOf(dataTree({ ...context, ...read }));
    for (const path of ['posts[0].data.subtitle', 'item.data.subtitle', 'post.data.subtitle', 'item.data.seo.title']) {
      assert.equal(rows.get(path)?.note, 'empty', path);
    }
  }
  const found = rowsOf(dataTree({ ...context, valueSamples: { posts: [] } }));
  assert.equal(found.get('item.data.subtitle')?.note, 'empty', 'a query that finds nothing');
});

test('an empty collection lists what its schema declares, and one still being read says nothing of empty', () => {
  const empty = rowsOf(unread(listed(SCHEMA, 0)));
  assert.equal(empty.get('blogEntries[0].data.title').note, 'empty');
  assert.equal(empty.get('blogEntries').noEntries, undefined);
  const reading = rowsOf(unread(listed(SCHEMA, 3)));
  assert.equal(reading.get('blogEntries[0].data.title').note, undefined);
  assert.equal(reading.get('blogEntries').lazy, true);
  // Main cannot count what a loader of the project's own fetches, so its 0 is not "none".
  const custom = rowsOf(unread(listed(undefined, 0, 'blog', 'custom')));
  assert.equal(custom.get('blogEntries').noEntries, undefined);
});

test('with no schema, or one that cannot be read, the sampled fields stay as they were', () => {
  const plain = rowsOf(dataTree({ frontmatter: '', collections: [{ name: 'blog', count: 1 }], collectionSamples: { blog: entry({ title: 'One' }) } }));
  const union = {
    oneOf: [
      { type: 'object', properties: { a: text } },
      { type: 'object', properties: { b: text } },
    ],
  };
  for (const schema of [undefined, { type: 42 }, { properties: [] }, union, {}]) {
    assert.deepEqual(rowsOf(unread(listed(schema), entry({ title: 'One' }))), plain);
    assert.equal(rowsOf(unread(listed(schema, 0))).get('blogEntries').noEntries, true);
  }
});

test('a schema that holds itself ends, and still marks what an entry holds at any depth', () => {
  const comment = { type: 'object', properties: { body: text, reply: { $ref: '#/$defs/comment' } } };
  const schema = { type: 'object', properties: { thread: { $ref: '#/$defs/comment' } }, $defs: { comment } };
  const rows = rowsOf(unread(listed(schema), entry({ thread: { body: 'a', reply: { body: 'b', reply: { body: 'c' } } } })));
  assert.equal(rows.get('blogEntries[0].data.thread.reply.reply.reply').note, 'empty');
  assert.ok(rowsOf(unread(listed(schema, 0))).size < 20);
});

// What the code reads, with `posts` as the page has it. The picker's paths are plain member steps, so they run as they are.
const run = (code, scope) => new Function(...Object.keys(scope), `return ${code};`)(...Object.values(scope));

test('what is written reads nothing, rather than stopping the page, where a value is missing', () => {
  const tree = dataTree({
    frontmatter: "const posts = await getCollection('blog');",
    projectCollections: [listed(SCHEMA)],
    collectionSamples: { blog: entry({ title: 'One', seo: { title: 'S' }, gallery: [{ caption: 'c' }], meta: {} }) },
    ancestorHeads: ['posts.map((item) => ('],
  });
  const written = (path) => writtenPathOf(tree, path);
  // Nothing to guard: the field itself may be missing, and that renders as nothing already.
  assert.equal(written('item.data.title'), 'item.data.title');
  assert.equal(written('item.data.subtitle'), 'item.data.subtitle');
  assert.equal(written('item.data.meta.note'), 'item.data.meta.note');
  assert.equal(written('item.data.seo.title'), 'item.data.seo?.title');
  assert.equal(written('item.data.seo.share.image'), 'item.data.seo?.share?.image');
  assert.equal(written('item.data.gallery[0].caption'), 'item.data.gallery?.[0]?.caption');
  assert.equal(written('not.in.the.tree'), 'not.in.the.tree');
  assert.equal(writtenListOf(tree, 'item.data.gallery'), '(item.data.gallery ?? [])');
  assert.equal(writtenListOf(tree, 'posts'), 'posts');
  const bare = { item: { data: { title: 'Bare', meta: {} } } };
  for (const path of rowsOf(tree).keys()) {
    if (path.startsWith('item.')) {
      assert.doesNotThrow(() => run(written(path), bare), path);
    }
  }
  // Every place that draws a binding still reads it as data: whole in words, and with its `?` kept alone in a prop.
  const code = 'item.data.gallery?.[0]?.caption';
  assert.deepEqual(partsFromValue({ type: 'expr', value: `\`By \${${code}}\`` }), [{ text: 'By ' }, { expr: code }]);
  const alone = partsFromValue({ type: 'expr', value: code });
  assert.equal(valueFromParts(alone, { mode: 'code' }).value, code);
  assert.ok(isChippable(code));
  const branch = readConditionalExpression('item.data.title ? item.data.seo?.title : undefined');
  assert.deepEqual(branch.groups[0].value, { kind: 'reference', path: 'item.data.seo?.title' });
  // And a loop over a list that may be missing is still the row of that list.
  const reading = readLoop({ frontmatter: '', imports: [], data: '(item.data.gallery ?? [])' });
  assert.equal(sourcePath(reading.query.source), 'item.data.gallery');
  assert.equal(run('(item.data.gallery ?? [])', bare).length, 0);
  assert.equal(pureBindingPath(`{${code}}`), code);
  assert.equal(parseBoundPath(code)?.steps.length, 4);
});

async function mounted(context, props) {
  const root = createRoot(document.getElementById('root'));
  const picks = [];
  const asked = [];
  const draw = (next) =>
    act(async () =>
      root.render(
        React.createElement(DataPicker, {
          onPick: (written, need) => picks.push([written, need]),
          onExpand: (node) => asked.push(node.key),
          sources: 'open',
          ...next,
        }),
      ),
    );
  await draw(props);
  context.after(() => act(async () => root.unmount()));
  const row = (label) => [...document.querySelectorAll('.dp-row')].find((found) => found.querySelector('.dp-key')?.textContent === label);
  const click = (target) =>
    act(async () => {
      for (const type of ['mousedown', 'click']) {
        target.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, cancelable: true }));
      }
    });
  return { picks, asked, draw, row, open: (label) => click(row(label).querySelector('.dp-twist')), pick: (label) => click(row(label)) };
}

test('picking from an empty collection writes a path that waits for its first entry', async (context) => {
  const picker = await mounted(context, { tree: unread(listed(SCHEMA, 0)) });
  await picker.open('blog');
  assert.deepEqual(picker.asked, ['blog'], 'the entry is still asked for');
  assert.equal(document.querySelectorAll('.dp-loading').length, 0);
  await picker.open('0');
  await picker.open('data');
  assert.match(picker.row('subtitle').textContent, /empty/);
  await picker.pick('subtitle');
  const [[written, need]] = picker.picks;
  assert.equal(written, 'blogEntries[0]?.data.subtitle');
  assert.equal(need.collection, 'blog');
  assert.equal(run(written, { blogEntries: [] }), undefined);
  // Opened on what it wrote, the picker marks the row rather than adding a missing one.
  await picker.draw({ tree: unread(listed(SCHEMA, 0)), current: written });
  assert.equal(document.querySelectorAll('.dp-row[aria-selected="true"], .dp-row.selected, .dp-row.on').length, 1);
  assert.doesNotMatch(document.body.textContent, /not in this entry/);
});

test('a collection with neither entries nor schema says so instead of reading for good', async (context) => {
  const picker = await mounted(context, { tree: unread(listed(undefined, 0)) });
  await picker.open('blog');
  assert.equal(document.querySelector('.dp-loading').textContent, 'No entries yet.');
});

test('a loop’s Source offers a list no entry fills in', () => {
  const catalog = { collections: [{ source: { kind: 'astro', collection: 'blog' }, title: 'Blog', count: 0 }], sanity: { kind: 'none' } };
  const data = (collection) => ({ tree: [], samples: {}, frontmatter: '', file: 'src/pages/index.astro', projectCollections: [collection] });
  const rows = rowsOf(sourceTree(catalog, data(listed(SCHEMA, 0)), {}));
  assert.equal(rows.get('astro:blog.gallery').pickable, true);
  assert.equal(rows.get('astro:blog.title').pickable, false);
  assert.equal(rowsOf(sourceTree(catalog, data(listed(undefined, 0)), {})).get('astro:blog').noEntries, true);
});
