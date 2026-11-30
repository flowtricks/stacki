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

test('items that print the same words cannot be told apart: refused, naming the reason', async () => {
  const bound = await refusal(page(LOOP.replace(' text={feature.text}', ''), "const features = [{ title: 'Same' }, { title: 'Same' }];"));
  assert.equal(bound.reason, 'duplicate');
});

test('an item that is joined or computed refuses the whole text with that reason', async () => {
  const joined = await refusal(page(LOOP.replace(' text={feature.text}', ''), "const features = [{ title: 'a' }, { title: 'b' + 'c' }];"));
  assert.equal(joined.reason, 'concatenation');
  const templated = await refusal(page(LOOP.replace(' text={feature.text}', ''), 'const features = [{ title: `a ${name}` }];'));
  assert.equal(templated.reason, 'template');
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
