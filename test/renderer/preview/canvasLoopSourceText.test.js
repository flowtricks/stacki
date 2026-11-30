// Goal: text a component prints from a loop item (`features.map((feature) => <Card heading={feature.text} />)`) is edited on the
// canvas by writing the string literal it comes from, whatever kind of source holds the list. The report: double clicking such a
// Card's words said "filled in from each item of a loop: edit it in the collection's source", though the list is a plain array
// in the page's own frontmatter (or in a module, a JSON file) that the editor can write.
// Method: the real planner and binding reader read pages with loops, and each text is saved through a host that records the
// writes. Positive space: a frontmatter array, an imported module, a JSON file, nested loops, every quote style, escapes,
// unicode and a multiline template, one history step per edit, and the page string that comes back after Undo. Negative space:
// a list that cannot be counted, an item that is not a plain string, items that repeat the same words, a literal prop, a
// loop head the walk cannot read, no binding reader. Every refusal names why and writes nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');

const dom = new JSDOM('<body></body>');
for (const name of ['document', 'window', 'HTMLElement', 'Node', 'Element', 'Text', 'Comment', 'NodeFilter']) {
  global[name] = name === 'document' ? dom.window.document : name === 'window' ? dom.window : dom.window[name];
}
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { canvasPropEdits } = loadRenderer('src/app/model/canvasPropText.ts');
const { boundPropReader, boundListCounter } = loadRenderer('src/app/model/canvasBoundText.ts');
const { createTreeIndex } = loadRenderer('src/editor/editorTree.ts');

const ROOT = '/site';
const PAGE_FILE = 'src/pages/index.astro';
const CARD = ['---', 'const { heading, text } = Astro.props;', '---', '<div class="card"><h3>{heading}</h3><p>{text}</p></div>'].join('\n');
const FILES = { '/site/src/components/Card.astro': CARD };
const COMPONENTS = [
  {
    name: 'Card',
    path: '/site/src/components/Card.astro',
    origin: { kind: 'project' },
    schema: [
      { name: 'heading', type: 'string', required: false },
      { name: 'text', type: 'string', required: false },
    ],
  },
];
const IMPORT = 'import Card from "@/components/Card.astro";';

const parsed = (text) => parsePage(text, { locs: true }).model;
const page = (body, frontmatter = '') => ['---', IMPORT, frontmatter, '---', body].join('\n');
const LOOP = '{features.map((feature) => <Card heading={feature.title} text={feature.text} />)}';
const FEATURES =
  "const features = [{ title: 'Fast', text: 'Quick builds' }, { title: 'Safe', text: \"Typed all the way\" }, { title: 'Open', text: `Plain files` }];";

// Plans the page's prop texts the way the desktop shell does and records what the host is asked to write.
async function plan(source, modules = {}) {
  const model = parsed(source);
  const tree = createTreeIndex(model.nodes);
  const applied = [];
  const writes = [];
  const files = Object.fromEntries(Object.entries(modules).map(([spec, file]) => [spec, { ...file }]));
  const document = {
    file: PAGE_FILE,
    source,
    nodes: model.nodes,
    pathFor: (id) => tree.path(id),
    apply: async (next, position) => applied.push({ source: next, position }),
  };
  const host = {
    readModule: async (_from, spec) => (files[spec] === undefined ? undefined : { file: files[spec].file, text: files[spec].text }),
    readFile: async (file) => Object.values(files).find((entry) => entry.file === file)?.text,
    writeModule: async (write) => {
      writes.push(write);
    },
    undo: async () => {},
  };
  const words = { saved: (path, file) => `${path} in ${file}`, undo: 'Undo', sourceChanged: 'The data changed on disk while editing' };
  const found = await canvasPropEdits(document, {
    projectPath: ROOT,
    file: `${ROOT}/${PAGE_FILE}`,
    nodes: model.nodes,
    imports: model.imports,
    components: COMPONENTS,
    label: 'Component text',
    relative: (file) => file.slice(ROOT.length + 1),
    read: async (file) => (FILES[file] === undefined ? undefined : parsed(FILES[file])),
    setProp: () => assert.fail('a prop in a loop is never written as an attribute'),
    bound: boundPropReader(document, host, words),
    boundList: boundListCounter(document, host),
  });
  return { found, applied, writes, source, files };
}
const forProp = (found, prop) => found.filter((entry) => entry.target.key.includes(`:${prop}:`));

test('every copy of a loop Card is its own text, and typing writes the array item in the page frontmatter', async () => {
  const { found, applied, source } = await plan(page(LOOP, FEATURES));
  const headings = forProp(found, 'heading');
  assert.deepEqual(
    headings.map((entry) => entry.target.value),
    ['Fast', 'Safe', 'Open'],
  );
  assert.deepEqual(new Set(headings.map((entry) => entry.target.key)).size, 3, 'each copy has its own key');
  assert.match(headings[1].target.key, /~1$/);
  assert.deepEqual(headings[0].bound, { kind: 'source', expression: 'features[0].title', file: '', uses: 1 });
  await headings[1].apply('Secure');
  assert.equal(applied.length, 1, 'one history step');
  assert.equal(applied[0].source, source.replace("title: 'Safe'", "title: 'Secure'"), 'only that string changed, quote style kept');
});

test('quote styles, escapes, unicode and a multiline value are written as the literal needs', async () => {
  const { found, applied, source } = await plan(page(LOOP, FEATURES));
  const texts = forProp(found, 'text');
  await texts[0].apply("It's fast & é 日本");
  assert.equal(applied.at(-1).source, source.replace("text: 'Quick builds'", "text: 'It\\'s fast & é 日本'"), 'a single-quoted string escapes its quote');
  await texts[1].apply('Say "hi"\nand bye');
  assert.equal(applied.at(-1).source, source.replace('"Typed all the way"', '"Say \\"hi\\"\\nand bye"'), 'a double-quoted string escapes quotes and a newline');
  await texts[2].apply('Two\nlines');
  assert.equal(applied.at(-1).source, source.replace('`Plain files`', '`Two\nlines`'), 'a template literal keeps a real line break');
});

test('unchanged words write nothing', async () => {
  const { found, applied } = await plan(page(LOOP, FEATURES));
  await forProp(found, 'heading')[0].apply('Fast');
  assert.deepEqual(applied, []);
});

test('items of an imported module are written in that module, as one write that names the bytes it replaces', async () => {
  const modules = {
    '@/data/features': {
      file: 'src/data/features.ts',
      text: "export const features = [\n  { title: 'One', text: 'a' }, // first\n  { title: 'Two', text: 'b' },\n];\n",
    },
  };
  const source = page(LOOP, "import { features } from '@/data/features';");
  const { found, writes, applied } = await plan(source, modules);
  const headings = forProp(found, 'heading');
  assert.equal(headings.length, 2);
  assert.equal(headings[1].bound.file, 'src/data/features.ts');
  await headings[1].apply('Deux');
  assert.deepEqual(applied, [], 'the page is untouched');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].before, modules['@/data/features'].text);
  assert.equal(writes[0].after, modules['@/data/features'].text.replace("title: 'Two'", "title: 'Deux'"), 'the comment and the other items keep their bytes');
});

test('a JSON file read by the page is written as JSON', async () => {
  const modules = { './features.json': { file: 'src/pages/features.json', text: '[{"title":"A \\"q\\"","text":"x"},{"title":"B","text":"y"}]' } };
  const { found, writes } = await plan(page(LOOP, "import features from './features.json';"), modules);
  await forProp(found, 'heading')[0].apply('Café "new"');
  assert.equal(writes[0].after, '[{"title":"Café \\"new\\"","text":"x"},{"title":"B","text":"y"}]');
});

test('nested loops walk every pair of items, and each copy has its own key', async () => {
  const source = page(
    '{groups.map((group) => (<div>{group.items.map((item) => <Card heading={item.name} />)}</div>))}',
    "const groups = [{ items: [{ name: 'a1' }, { name: 'a2' }] }, { items: [{ name: 'b1' }] }];",
  );
  const { found, applied } = await plan(source);
  assert.deepEqual(
    found.map((entry) => entry.target.value),
    ['a1', 'a2', 'b1'],
  );
  assert.match(found[2].target.key, /~1~0$/);
  await found[2].apply('b-one');
  assert.match(applied[0].source, /name: 'b-one'/);
});

test('a prop that ignores the loop item prints one string everywhere: typing writes that one source', async () => {
  const { found, applied } = await plan(page('{features.map((feature) => <Card heading={title} />)}', `${FEATURES}\nconst title = 'Same';`));
  assert.equal(found.length, 1);
  assert.equal(found[0].bound.kind, 'source');
  await found[0].apply('Everywhere');
  assert.match(applied[0].source, /const title = 'Everywhere'/);
});

async function refusal(source, modules) {
  const { found, applied, writes } = await plan(source, modules);
  assert.equal(found.length, 1, 'one refused text, however many items');
  assert.equal(found[0].bound.kind, 'blocked');
  await assert.rejects(found[0].apply('Typed'));
  assert.deepEqual([applied, writes], [[], []], 'a refusal never touches a file');
  return found[0].bound;
}

const FILTERED = '{features.filter(Boolean).map((feature) => <Card heading={feature.title} />)}';

test('where a filter hides the copies’ positions, items that print the same words cannot be told apart: refused, naming the reason', async () => {
  const bound = await refusal(page(FILTERED, "const features = [{ title: 'Same' }, { title: 'Same' }];"));
  assert.equal(bound.reason, 'duplicate');
});

test('items that are joined or computed are refused one copy at a time, and the others stay editable', async () => {
  const source = page(LOOP.replace(' text={feature.text}', ''), "const features = [{ title: 'a' }, { title: 'b' + 'c' }, { title: `x ${name}` }];");
  const { found, applied } = await plan(source);
  assert.deepEqual(
    found.map((entry) => (entry.bound.kind === 'blocked' ? entry.bound.reason : 'source')),
    ['source', 'concatenation', 'template'],
  );
  await assert.rejects(found[1].apply('Typed'));
  await found[0].apply('A');
  assert.equal(applied.length, 1);
  const unordered = await refusal(page(FILTERED, "const features = [{ title: 'a' }, { title: 'b' + 'c' }];"));
  assert.equal(unordered.reason, 'concatenation', 'without positions the loop is refused as a whole, as before');
});

test('a list the editor cannot count, or a loop head it cannot read, is named as a loop and never written', async () => {
  assert.equal((await refusal(page(LOOP.replace(' text={feature.text}', ''), 'const features = await fetchFeatures();'))).reason, 'call');
  assert.equal((await refusal(page('{Object.values(features).map((feature) => <Card heading={feature.title} />)}', FEATURES))).reason, 'loop');
  assert.equal((await refusal(page(LOOP.replace(' text={feature.text}', ''), 'let features = [{ title: "a" }];'))).reason, 'mutable');
});

test('a literal prop in a loop stays no target, and the page is never asked for an attribute write', async () => {
  const { found } = await plan(page('{features.map(() => <Card heading="Same" />)}', FEATURES));
  assert.deepEqual(found, []);
});

test('without a list counter the prop stays named as filled in from a loop', async () => {
  const model = parsed(page(LOOP, FEATURES));
  const tree = createTreeIndex(model.nodes);
  const found = await canvasPropEdits(
    { file: PAGE_FILE, source: '', nodes: model.nodes, pathFor: (id) => tree.path(id) },
    {
      projectPath: ROOT,
      file: `${ROOT}/${PAGE_FILE}`,
      nodes: model.nodes,
      imports: model.imports,
      components: COMPONENTS,
      label: 'Component text',
      relative: (file) => file.slice(ROOT.length + 1),
      read: async (file) => (FILES[file] === undefined ? undefined : parsed(FILES[file])),
      setProp: () => assert.fail('no write'),
      bound: async () => assert.fail('the reader is never asked about a loop variable'),
    },
  );
  assert.equal(found.length, 2);
  assert.ok(found.every((entry) => entry.bound.kind === 'blocked' && entry.bound.reason === 'loop'));
});

test('a source that changed on disk since it was traced is never overwritten', async () => {
  const modules = { '@/data/features': { file: 'src/data/features.ts', text: "export const features = [{ title: 'One' }, { title: 'Two' }];\n" } };
  const { found, writes, files } = await plan(page(LOOP.replace(' text={feature.text}', ''), "import { features } from '@/data/features';"), modules);
  // The host re-reads the file when the person types: a file that no longer holds the traced literal refuses.
  files['@/data/features'].text = 'export const features = [];\n';
  await assert.rejects(found[0].apply('Changed'), /changed on disk/);
  assert.deepEqual(writes, []);
});

test('sorting, filtering and slicing keep each item’s words, so a copy is still found by its own', async () => {
  const { found } = await plan(page('{features.filter(Boolean).slice(0, 2).map((feature) => <Card heading={feature.title} />)}', FEATURES));
  assert.deepEqual(
    found.map((entry) => entry.target.value),
    ['Fast', 'Safe', 'Open'],
    'every item is offered; the ones the page does not print never match a word on the canvas',
  );
});

// The owner's page: duplicate headings, a computed text, and texts that are one shared const. Each field of each copy is traced on
// its own and keyed by the copy's position, so a repeated heading stays editable and a refusal names only the copy it belongs to.
const OWNER_FRONTMATTER = [
  'const lorem = "Lorem ipsum dolor sit amet";',
  'const features = [',
  '  { heading: "User focused", icon: featureFocus, text: lorem.replace("dolor sit", "<strong>dolor sit</strong>") },',
  '  { heading: "Global", icon: featureGlobal, text: lorem },',
  '  { heading: "Global", icon: featureGlobal, text: lorem },',
  '  { heading: "User focused", icon: featureFocus, text: lorem },',
  '];',
].join('\n');
const OWNER_LOOP = '{features.map((feature) => <Card heading={feature.heading} icon={feature.icon} text={feature.text} />)}';

test('owner fixture: repeated headings are all editable, each by the position of its copy', async () => {
  const { found, applied, source } = await plan(page(OWNER_LOOP, OWNER_FRONTMATTER));
  const headings = forProp(found, 'heading');
  assert.equal(headings.length, 4);
  assert.ok(headings.every((entry) => entry.bound.kind === 'source'));
  assert.deepEqual(
    headings.map((entry) => entry.target.copy),
    [0, 1, 2, 3].map((index) => ({ path: headings[0].target.scope, index, of: 4 })),
  );
  assert.equal(new Set(headings.map((entry) => entry.target.key)).size, 4);
  await headings[2].apply('Worldwide');
  assert.equal(applied.length, 1);
  const first = source.indexOf('heading: "Global"');
  const second = source.indexOf('heading: "Global"', first + 1);
  assert.equal(
    applied[0].source,
    source.slice(0, second) + 'heading: "Worldwide"' + source.slice(second + 'heading: "Global"'.length),
    'copy 3 writes item 3 only',
  );
});

test('owner fixture: the computed text and the shared const are refused per copy, headings in the same loop stay editable', async () => {
  const { found, applied, writes } = await plan(page(OWNER_LOOP, OWNER_FRONTMATTER));
  const texts = forProp(found, 'text');
  assert.equal(texts.length, 4, 'one refused text per copy, not one for the loop');
  assert.deepEqual(
    texts.map((entry) => [entry.bound.kind, entry.bound.reason]),
    [
      ['blocked', 'call'],
      ['blocked', 'shared'],
      ['blocked', 'shared'],
      ['blocked', 'shared'],
    ],
  );
  assert.deepEqual(
    texts.map((entry) => entry.target.copy.index),
    [0, 1, 2, 3],
  );
  assert.equal(new Set(texts.map((entry) => entry.target.key)).size, 4);
  for (const entry of texts) {
    await assert.rejects(entry.apply('Typed'));
  }
  assert.deepEqual([applied, writes], [[], []]);
  assert.equal(forProp(found, 'icon').length, 0, 'a prop that is not text offers nothing');
});

test('a const used by one item only is that item’s own text and stays editable', async () => {
  const source = page(LOOP.replace(' text={feature.text}', ''), "const one = 'Solo';\nconst features = [{ title: one }, { title: 'Other' }];");
  const { found, applied } = await plan(source);
  assert.deepEqual(
    found.map((entry) => entry.bound.kind),
    ['source', 'source'],
  );
  await found[0].apply('Alone');
  assert.match(applied[0].source, /const one = 'Alone'/);
});

test('a loop whose copies may be filtered, sorted or hidden is not indexed by position: it keeps matching by words', async () => {
  const { found } = await plan(page('{features.filter(Boolean).map((feature) => <Card heading={feature.heading} />)}', OWNER_FRONTMATTER));
  assert.ok(found.length > 0);
  assert.ok(found.every((entry) => entry.target.copy === undefined));
  const hidden = await plan(page('{features.map((feature) => feature.heading && <Card heading={feature.heading} />)}', OWNER_FRONTMATTER));
  assert.ok(hidden.found.every((entry) => entry.target.copy === undefined));
});

test('element text in the same loop is indexed the same way', async () => {
  const body = '{features.map((feature) => <h3>{feature.heading}</h3>)}';
  const source = page(body, OWNER_FRONTMATTER);
  const model = parsed(source);
  const { canvasBoundEdits } = loadRenderer('src/app/model/canvasBoundText.ts');
  const tree = createTreeIndex(model.nodes);
  const applied = [];
  const document = { file: PAGE_FILE, source, nodes: model.nodes, pathFor: (id) => tree.path(id), apply: async (next) => applied.push(next) };
  const host = { readModule: async () => undefined, readFile: async () => undefined };
  const edits = await canvasBoundEdits(document, host, { saved: () => '', undo: '', sourceChanged: '' });
  const targets = edits.filter((entry) => entry.bound.kind === 'source');
  assert.deepEqual(
    targets.map((entry) => entry.target.copy.index),
    [0, 1, 2, 3],
  );
  await targets[3].apply('Last');
  assert.equal((applied[0].match(/heading: "User focused"/g) ?? []).length, 1, 'only copy 4 changed');
  assert.match(applied[0], /heading: "Last", icon: featureFocus, text: lorem \}/);
});

test('frame: with two cards titled alike, a click in copy 3 matches the target of item 3, never item 2', async () => {
  const { matchCanvasText, inCopy } = loadRenderer('electron/preload/frameTextMatch.ts');
  const { found } = await plan(page(OWNER_LOOP, OWNER_FRONTMATTER));
  const headings = forProp(found, 'heading');
  const scope = headings[0].target.scope;
  const host = document.createElement('div');
  host.innerHTML = ['User focused', 'Global', 'Global', 'User focused']
    .map((words) => `<div data-avb-p="${scope}"><h3 data-avb-p="${headings[0].target.parent}">${words}</h3></div>`)
    .join('');
  document.body.append(host);
  try {
    const titles = [...host.querySelectorAll('h3')];
    const matches = (copy) => headings.map((entry) => matchCanvasText(entry.target, titles[copy]) !== undefined);
    assert.deepEqual(matches(1), [false, true, false, false], 'copy 2 is item 2');
    assert.deepEqual(matches(2), [false, false, true, false], 'copy 3 is item 3, though item 2 spells the same words');
    assert.deepEqual(matches(3), [false, false, false, true]);
    // A page that draws another number of copies than the editor counted cannot be told by position: the words decide.
    host.firstElementChild.remove();
    assert.equal(inCopy(headings[1].target.copy, host.querySelector('h3')), true);
  } finally {
    host.remove();
  }
});

test('frame: a refusal belongs to its own copy, so the editable copy beside it is not refused', async () => {
  const { found } = await plan(page(OWNER_LOOP, OWNER_FRONTMATTER));
  const texts = forProp(found, 'text');
  const { inCopy } = loadRenderer('electron/preload/frameTextMatch.ts');
  const scope = texts[0].target.scope;
  const host = document.createElement('div');
  host.innerHTML = [0, 1, 2, 3].map(() => `<div data-avb-p="${scope}"><p>words</p></div>`).join('');
  document.body.append(host);
  try {
    const paragraphs = [...host.querySelectorAll('p')];
    const owners = paragraphs.map((paragraph) => texts.findIndex((entry) => inCopy(entry.target.copy, paragraph)));
    assert.deepEqual(owners, [0, 1, 2, 3], 'each copy is named by exactly its own refusal');
  } finally {
    host.remove();
  }
});
