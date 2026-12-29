// Goal: text a page prints from a content collection it loops over (`posts.map((post) => <h2>{post.data.title}</h2>)` over
// `await getCollection('blog')`) is edited on the canvas by writing the entry's own field. The report: such text could not be
// typed into at all. Each entry is its own text, found by its words (the page may sort or filter), so typing in one card writes
// that entry only, and every copy of the entry shows the change after the file is written.
// Method: the real tracing reads page sources against a fake collection host that records writes. Positive space: element text
// and component props in a loop, nested field paths, filter/sort/slice chains, one write per edit with the exact field,
// and Undo and Redo through the real desktop host over a stubbed bridge. Negative space: collections the host refuses (remote,
// guessed ids), entries that repeat words, a list that is not read straight from `getCollection`, a computed field, a changed
// entry. A refusal writes nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');

const dom = new JSDOM('<body></body>');
for (const name of ['document', 'window', 'HTMLElement', 'Node', 'Element', 'Text', 'Comment', 'NodeFilter']) {
  global[name] = name === 'document' ? dom.window.document : name === 'window' ? dom.window : dom.window[name];
}
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { canvasBoundEdits, boundPropReader, boundListCounter, boundCollectionReader } = loadRenderer('src/app/model/canvasBoundText.ts');
const { canvasPropEdits } = loadRenderer('src/app/model/canvasPropText.ts');
const { collectionOfList, collectionFieldsOf } = loadRenderer('src/app/model/canvasCollectionText.ts');
const { canvasContentEdits, contentCollectionHost } = loadRenderer('src/app/model/canvasTextContent.ts');
const { createTreeIndex } = loadRenderer('src/editor/editorTree.ts');

const FILE = 'src/pages/index.astro';
const ROOT = '/site';
const IMPORT = "import { getCollection } from 'astro:content';";
const WORDS = { saved: (path, file) => `${path} in ${file}`, undo: 'Undo', sourceChanged: 'changed' };
const page = (body, list = "const posts = await getCollection('blog');") => ['---', IMPORT, list, '---', body].join('\n');

function entries() {
  return [
    { id: 'one', file: 'src/content/blog/one.md', data: { title: 'First post', hero: { heading: 'Hero one' } } },
    { id: 'two', file: 'src/content/blog/two.md', data: { title: 'Second post', hero: { heading: 'Hero two' } } },
  ];
}

// A host over an in-memory collection: every write is recorded, and rewrites the entry as the real one does.
function collectionHost(initial = entries(), options = {}) {
  const store = initial;
  const writes = [];
  const toasts = [];
  return {
    store,
    writes,
    toasts,
    host: {
      readModule: async () => undefined,
      readFile: async () => undefined,
      undo: async () => {},
      collections: {
        entries: async (name) => (name === 'blog' && !options.refuse ? store.map((entry) => ({ ...entry })) : undefined),
        writeField: async (write) => {
          writes.push(write);
          const entry = store.find((candidate) => candidate.id === write.id);
          if (entry === undefined || options.stale) {
            throw new Error(`${write.file} changed on disk`);
          }
          let target = entry.data;
          for (const field of write.fields.slice(0, -1)) {
            target = target[field];
          }
          assert.equal(target[write.fields.at(-1)], write.before, 'the host is told what the field held');
          target[write.fields.at(-1)] = write.after;
        },
      },
    },
  };
}

async function elementEdits(source, collection) {
  const model = parsePage(source, { locs: true }).model;
  const tree = createTreeIndex(model.nodes);
  const document = {
    file: FILE,
    projectPath: ROOT,
    source,
    nodes: model.nodes,
    pathFor: (id) => tree.path(id),
    apply: async () => assert.fail('the page is not written'),
  };
  return canvasBoundEdits(document, collection.host, WORDS);
}

test('each entry is its own text of a loop, found by its words, and typing writes that entry’s field only', async () => {
  const collection = collectionHost();
  const found = await elementEdits(page('{posts.map((post) => <h2>{post.data.title}</h2>)}'), collection);
  assert.deepEqual(
    found.map((entry) => entry.target.value),
    ['First post', 'Second post'],
  );
  assert.notEqual(found[0].target.key, found[1].target.key);
  assert.deepEqual(found[1].bound, { kind: 'source', expression: 'data.title', file: 'src/content/blog/two.md', uses: 1 });
  await found[1].apply('Second, revised');
  assert.equal(collection.writes.length, 1);
  assert.deepEqual(
    { ...collection.writes[0] },
    { collection: 'blog', id: 'two', file: 'src/content/blog/two.md', fields: ['title'], before: 'Second post', after: 'Second, revised' },
  );
  assert.equal(collection.store[0].data.title, 'First post', 'the other entry is untouched');
});

test('nested fields, and a list that is filtered, sorted or sliced, still name the entry by its words', async () => {
  const collection = collectionHost();
  const source = page(
    '{posts.map((post) => <p>{post.data.hero.heading}</p>)}',
    "const posts = (await getCollection('blog', ({ data }) => !data.draft)).sort((a, b) => 1).slice(0, 5).reverse();",
  );
  const found = await elementEdits(source, collection);
  assert.deepEqual(
    found.map((entry) => entry.target.value),
    ['Hero one', 'Hero two'],
  );
  await found[0].apply('Hero uno');
  assert.deepEqual(collection.writes[0].fields, ['hero', 'heading']);
});

test('unchanged words, and words that are only whitespace changes, are the typed value as the canvas gives it', async () => {
  const collection = collectionHost();
  const found = await elementEdits(page('{posts.map((post) => <h2>{post.data.title}</h2>)}'), collection);
  await found[0].apply('First post');
  assert.deepEqual(collection.writes, [], 'a look is never an edit');
});

test('unicode, quotes and a line break are the entry’s words as typed', async () => {
  const collection = collectionHost();
  const found = await elementEdits(page('{posts.map((post) => <h2>{post.data.title}</h2>)}'), collection);
  await found[0].apply('Café "ünï" 日本\'s');
  assert.equal(collection.store[0].data.title, 'Café "ünï" 日本\'s');
});

test('entries that print the same words cannot be told apart: one refusal, nothing offered', async () => {
  const same = entries();
  same[1].data.title = 'First post';
  const collection = collectionHost(same);
  const found = await elementEdits(page('{posts.map((post) => <h2>{post.data.title}</h2>)}'), collection);
  assert.equal(found.length, 1);
  assert.deepEqual([found[0].bound.kind, found[0].bound.reason], ['blocked', 'duplicate']);
  await assert.rejects(found[0].apply('x'));
  assert.deepEqual(collection.writes, []);
});

test('a collection the host will not write (a remote loader, guessed ids) offers nothing new and is never written', async () => {
  const collection = collectionHost(entries(), { refuse: true });
  const found = await elementEdits(page('{posts.map((post) => <h2>{post.data.title}</h2>)}'), collection);
  assert.ok(found.every((entry) => entry.bound?.kind !== 'source'));
  assert.deepEqual(collection.writes, []);
});

test('only a list read straight from getCollection is followed', async () => {
  const cases = [
    "const posts = (await getCollection('blog')).map((post) => ({ ...post, data: { ...post.data, title: post.data.title + '!' } }));",
    'const posts = await fetchPosts();',
    "let posts = await getCollection('blog');",
    'const posts = await getCollection(name);',
  ];
  for (const list of cases) {
    const collection = collectionHost();
    const found = await elementEdits(page('{posts.map((post) => <h2>{post.data.title}</h2>)}', list), collection);
    assert.ok(
      found.every((entry) => entry.bound?.kind !== 'source'),
      list,
    );
    assert.deepEqual(collection.writes, [], list);
  }
  assert.equal(collectionOfList(page('', "const posts = await getCollection('blog');"), 'posts'), 'blog');
  assert.equal(collectionOfList(page('', "const posts = await getCollection('blog');\nconst posts = 1;"), 'posts'), undefined);
  assert.equal(
    collectionOfList('---\nconst posts = await getCollection("blog");\n---', 'posts'),
    undefined,
    'getCollection must be imported from astro:content',
  );
});

test('only plain data fields are written: a call on the field, an index, the entry’s id and body are not', () => {
  assert.deepEqual(collectionFieldsOf('post.data.title', 'post'), ['title']);
  assert.deepEqual(collectionFieldsOf('post.data.hero.heading', 'post'), ['hero', 'heading']);
  for (const expression of ['post.id', 'post.body', 'post.data', 'post.data.tags[0]', 'other.data.title', 'post.data.title.toUpperCase()']) {
    assert.equal(collectionFieldsOf(expression, 'post'), undefined, expression);
  }
});

test('a component prop set from an entry is edited at the entry, escaped when the component prints it as HTML', async () => {
  const card = ['---', 'const { heading } = Astro.props;', '---', '<h3>{heading}</h3>'].join('\n');
  const text = [
    '---',
    'import Card from "@/components/Card.astro";',
    IMPORT,
    "const posts = await getCollection('blog');",
    '---',
    '{posts.map((post) => <Card heading={post.data.title} />)}',
  ].join('\n');
  const model = parsePage(text, { locs: true }).model;
  const tree = createTreeIndex(model.nodes);
  const collection = collectionHost();
  const document = { file: FILE, projectPath: ROOT, source: text, nodes: model.nodes, pathFor: (id) => tree.path(id) };
  const found = await canvasPropEdits(document, {
    projectPath: ROOT,
    file: `${ROOT}/${FILE}`,
    nodes: model.nodes,
    imports: model.imports,
    components: [
      { name: 'Card', path: '/site/src/components/Card.astro', origin: { kind: 'project' }, schema: [{ name: 'heading', type: 'string', required: false }] },
    ],
    label: 'Component text',
    relative: (file) => file.slice(ROOT.length + 1),
    read: async (file) => (file === '/site/src/components/Card.astro' ? parsePage(card, { locs: true }).model : undefined),
    setProp: () => assert.fail('a prop in a loop is never an attribute write'),
    bound: boundPropReader(document, collection.host, WORDS),
    boundList: boundListCounter(document, collection.host),
    boundCollection: boundCollectionReader(document, collection.host, WORDS),
  });
  assert.deepEqual(
    found.map((entry) => entry.target.value),
    ['First post', 'Second post'],
  );
  assert.match(found[0].target.key, /~c0$/);
  await found[1].apply('Second v2');
  assert.deepEqual([collection.writes[0].id, collection.writes[0].after], ['two', 'Second v2']);
});

// The real desktop host over a stubbed bridge: reads, validates and writes through the content channels, and records one
// history command whose Undo and Redo are the same guarded write the other way round.
function stubBridge(initial) {
  const entriesNow = initial.map((entry) => JSON.parse(JSON.stringify(entry)));
  const sent = [];
  window.avb = {
    contentEntries: async () => ({
      entries: entriesNow.map((entry) => ({ ...entry, format: 'md', locator: [], title: entry.id })),
      readOnly: false,
      collection: { name: 'blog' },
    }),
    validateContentEntry: async () => ({ issues: [] }),
    writeContentEntry: async (payload) => {
      sent.push(payload);
      const entry = entriesNow.find((candidate) => candidate.file === payload.entry.file);
      const [edit] = payload.edits;
      assert.deepEqual(payload.expected.data, entry.data, 'the write names the bytes it replaces');
      entry.data = { ...entry.data, [edit.path[0]]: edit.value };
      return { ok: true, changed: true };
    },
  };
  return { entriesNow, sent };
}

test('the desktop host writes the field, records one history command, and Undo and Redo restore it', async () => {
  const bridge = stubBridge(entries());
  const commands = [];
  const host = contentCollectionHost(ROOT, (command) => commands.push(command));
  const listed = await host.entries('blog');
  assert.deepEqual(
    listed.map((entry) => entry.id),
    ['one', 'two'],
  );
  const write = { collection: 'blog', id: 'one', file: 'src/content/blog/one.md', fields: ['title'], before: 'First post', after: 'Changed' };
  await host.writeField(write);
  assert.equal(commands.length, 1, 'one history step per edit');
  assert.equal(bridge.entriesNow[0].data.title, 'Changed');
  await commands[0].undo();
  assert.equal(bridge.entriesNow[0].data.title, 'First post', 'Undo restores the source');
  await commands[0].redo();
  assert.equal(bridge.entriesNow[0].data.title, 'Changed');
  assert.equal(bridge.sent.length, 3);
});

test('text printed from one getEntry field is one history step, and Undo and Redo reach the entry', async () => {
  const bridge = stubBridge(entries());
  const commands = [];
  const source = ['---', "import { getEntry } from 'astro:content';", "const post = await getEntry('blog', 'one');", '---', '<h2>{post.data.title}</h2>'].join(
    '\n',
  );
  const model = parsePage(source, { locs: true }).model;
  const tree = createTreeIndex(model.nodes);
  const document = { file: FILE, projectPath: ROOT, source, nodes: model.nodes, pathFor: (id) => tree.path(id) };
  const [edit] = await canvasContentEdits(document, 'Shared CMS', (command) => commands.push(command));
  await edit.apply('Typed on the canvas');
  assert.deepEqual([bridge.entriesNow[0].data.title, commands.length], ['Typed on the canvas', 1]);
  await commands[0].undo();
  assert.equal(bridge.entriesNow[0].data.title, 'First post');
  await commands[0].redo();
  assert.equal(bridge.entriesNow[0].data.title, 'Typed on the canvas');
});

test('the desktop host refuses to write an entry that no longer holds the traced words', async () => {
  const bridge = stubBridge(entries());
  const commands = [];
  const host = contentCollectionHost(ROOT, (command) => commands.push(command));
  bridge.entriesNow[0].data.title = 'Edited elsewhere';
  await assert.rejects(
    host.writeField({ collection: 'blog', id: 'one', file: 'one.md', fields: ['title'], before: 'First post', after: 'x' }),
    /changed on disk/,
  );
  assert.deepEqual([bridge.sent, commands], [[], []], 'nothing was written or recorded');
});

test('the desktop host offers no entry of a read-only collection, or one whose ids are guesses', async () => {
  const bridge = stubBridge(entries());
  const read = window.avb.contentEntries;
  const host = contentCollectionHost(ROOT, () => {});
  window.avb.contentEntries = async () => ({ ...(await read()), readOnly: true });
  assert.equal(await host.entries('blog'), undefined);
  window.avb.contentEntries = async () => ({ ...(await read()), idsAreGuesses: true });
  assert.equal(await host.entries('blog'), undefined);
  assert.equal(bridge.sent.length, 0);
});
