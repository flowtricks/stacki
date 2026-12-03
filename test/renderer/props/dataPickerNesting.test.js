// Goal: everything a page's frontmatter brings in is ONE group in the data picker. Under the frontmatter heading
// the page's own variables come first, then two collapsible parts with count badges: "Imports" (image and other
// asset imports, drawn with their picture) and "Imported files" (data and code modules the frontmatter imports).
// Content collections stay a group of their own, because they come from the project's content config. The
// project's data files the page does NOT import form a separate group, "Project data (not imported)", with one
// part per file, and a file the page imports appears once, under Imported files, never again there. A chip bound
// to inline1 (or to a name in an imported file) opens the right part and lights its row, and a search keeps the
// part each result lives in. A component keeps its props group and nests the same parts under its frontmatter, and a
// page with no frontmatter shows no parts at all.
//
// Method: the real DataPicker, pickerTree and projectSourceNodes, bundled with esbuild and rendered into jsdom with
// React's act, on a fixture page (own variables, an image import, a constants module and a JSON file it imports, a
// content collection, and two project data files of which one is imported). Headings, counts, rows and aria
// attributes are read from the DOM after each gesture. The pure grouping rules (dataPickerParts.ts) are checked
// directly, including a stable order, a tree with no frontmatter, and a part with no rows.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const loadRenderer = require('../../helpers/rendererModule');

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'FocusEvent']) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'data-picker-nesting.bundle.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as DataPicker } from './src/features/props/DataPicker.tsx';",
      "export { pickerTree } from './src/features/props/pickerImports.ts';",
    ].join('\n'),
    resolveDir: ROOT,
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  logLevel: 'silent',
  loader: { '.css': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
});
const { DataPicker, pickerTree } = require(output);
const { dataFileExports, projectSourceNodes } = loadRenderer('src/features/props/projectDataSources.ts');
const parts = loadRenderer('src/features/props/dataPickerParts.ts');
const { IMPORTS_PART, IMPORTED_FILES_PART } = loadRenderer('src/editor/dataParts.ts');

const PAGE = 'src/pages/index.astro';
const ORIGIN = { file: PAGE, page: undefined };
const FRONTMATTER = [
  'import inline1 from "@/assets/images/home/inline-1.webp";',
  'import inline2 from "@/assets/images/home/inline-2.webp";',
  'import { SITE } from "@/consts";',
  'import team from "@/data/team.json";',
  'const species = ["Oak", "Pine"];',
  "const title = 'Home';",
].join('\n');
const IMPORTS = [
  { name: 'inline1', path: '@/assets/images/home/inline-1.webp' },
  { name: 'inline2', path: '@/assets/images/home/inline-2.webp' },
  { name: 'SITE', path: '@/consts', named: true, imported: 'SITE' },
  { name: 'team', path: '@/data/team.json' },
];
// consts.ts exports SITE (imported by the page) and NAV (not); sitemap.settings.json is not imported at all.
const EXPORTS = dataFileExports([
  { rel: 'consts.ts#*general', data: { SITE: { name: 'Acme' }, NAV: ['Home', 'About'] } },
  { rel: 'sitemap.settings.json', data: { changefreq: 'weekly' } },
]);
const CONTEXT = {
  frontmatter: FRONTMATTER,
  imports: IMPORTS,
  importedValues: { SITE: { kind: 'data', value: { name: 'Acme' } } },
  valueSamples: { team: [{ name: 'Ada' }, { name: 'Lin' }] },
  collections: [{ name: 'stats', count: 2 }],
  projectSources: projectSourceNodes({ exports: EXPORTS, config: undefined, style: { kind: 'alias' }, file: PAGE, frontmatter: FRONTMATTER, imports: IMPORTS }),
};

const PROJECT = 'Project data (not imported)';
const sections = () => [...document.querySelectorAll('.dp-section')];
const heading = (text) => sections().find((element) => element.querySelector('.dp-section-heading')?.textContent === text);
const headingTexts = () => sections().map((element) => element.querySelector('.dp-section-heading').textContent);
const count = (text) => heading(text)?.querySelector('.dp-section-count')?.textContent;
const rowKeys = () => [...document.querySelectorAll('.dp-row')].map((row) => row.querySelector('.dp-key').textContent);
const rowPaths = () => [...document.querySelectorAll('.dp-row')].map((row) => row.getAttribute('data-tooltip').split(' — ')[0]);
const lit = () => [...document.querySelectorAll('.dp-row.selected')].map((row) => row.querySelector('.dp-key').textContent);
const click = (element) => act(async () => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
const search = (value) =>
  act(async () => {
    const input = document.querySelector('.dp-search input');
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });

async function mount(props, tree = pickerTree(CONTEXT)) {
  const container = document.createElement('div');
  document.body.replaceChildren(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(DataPicker, { tree, origin: ORIGIN, onPick() {}, ...props })));
  return root;
}

test('the tree tags what the frontmatter imports, and the picker order is own variables, Imports, Imported files', () => {
  const tree = pickerTree(CONTEXT);
  const byPath = new Map(tree.map((node) => [node.path, node]));
  assert.equal(byPath.get('species').part, undefined);
  assert.equal(byPath.get('title').part, undefined);
  assert.equal(byPath.get('inline1').part, IMPORTS_PART);
  assert.equal(byPath.get('inline2').part, IMPORTS_PART);
  assert.equal(byPath.get('SITE').part, IMPORTED_FILES_PART);
  assert.equal(byPath.get('team').part, IMPORTED_FILES_PART);
  for (const name of ['inline1', 'SITE', 'species']) {
    assert.equal(byPath.get(name).section, 'frontmatter', `${name} belongs to the frontmatter group`);
  }
  assert.deepEqual(
    parts
      .orderFrontmatterParts(tree)
      .map((node) => node.path)
      .filter((path) => ['species', 'title', 'inline1', 'inline2', 'SITE', 'team'].includes(path)),
    ['species', 'title', 'inline1', 'inline2', 'SITE', 'team'],
  );
});

test('one frontmatter group holds its variables, then Imports and Imported files with counts; collections and project data stay apart', async () => {
  const root = await mount({ current: undefined });
  assert.deepEqual(headingTexts(), ['index.astro frontmatter', 'Imports', 'Imported files', 'Content Collections', PROJECT]);
  assert.equal(count('Imports'), '2');
  assert.equal(count('Imported files'), '2');
  assert.equal(heading('index.astro frontmatter').hasAttribute('aria-expanded'), false, 'the frontmatter group never folds');
  assert.equal(heading('Imports').getAttribute('aria-expanded'), 'false', 'Imports are quiet and start folded');
  assert.equal(heading('Imported files').getAttribute('aria-expanded'), 'true', 'Imported files are data in scope and start open');
  assert.ok(heading('Imports').classList.contains('nested'), 'a part is drawn nested');
  assert.deepEqual(
    rowKeys(),
    ['species', 'title', 'SITE', 'name', 'team'],
    'own variables first, then the imported files (the first object opens, as it always does)',
  );
  await click(heading('Imports'));
  assert.deepEqual(rowKeys(), ['species', 'title', 'inline1', 'inline2', 'SITE', 'name', 'team'], 'the Imports part opens between them');
  await click(heading('Imported files'));
  assert.deepEqual(rowKeys(), ['species', 'title', 'inline1', 'inline2'], 'and each part folds on its own');
  await act(async () => root.unmount());
});

test('a data file the page imports appears once; files it does not import are listed apart, one part per file', async () => {
  const tree = pickerTree(CONTEXT);
  const names = tree.map((node) => node.path);
  assert.equal(names.filter((name) => name === 'SITE').length, 1, 'SITE is listed once, under Imported files');
  assert.ok(names.includes('NAV'), 'the other export of the same file is still reachable');
  const root = await mount({ current: undefined });
  await click(heading(PROJECT));
  assert.equal(heading(PROJECT).getAttribute('aria-expanded'), 'true');
  const files = headingTexts().slice(headingTexts().indexOf(PROJECT) + 1);
  assert.deepEqual(files, ['consts.ts', 'sitemap.settings.json'], 'a part per file');
  assert.equal(count('consts.ts'), '1', 'only NAV, which the page does not import');
  assert.equal(count('sitemap.settings.json'), '1');
  assert.equal(heading(PROJECT).getAttribute('data-tooltip'), 'Data files in this project that this page does not import yet. Picking one adds its import.');
  await act(async () => root.unmount());
});

test('a chip on an image import opens the Imports part and lights its row', async () => {
  const root = await mount({ current: 'inline1' });
  assert.equal(heading('Imports').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(lit(), ['inline1']);
  assert.ok(rowKeys().includes('inline2'));
  await act(async () => root.unmount());
  // `inline1.src` reads a member of the imported image: the import row is the one lit.
  const member = await mount({ current: 'inline1.src' });
  assert.deepEqual(lit(), ['inline1']);
  await act(async () => member.unmount());
});

test('a chip on a name from an imported file lights it inside Imported files; Imports stay folded', async () => {
  const root = await mount({ current: 'SITE.name' });
  assert.equal(heading('Imported files').getAttribute('aria-expanded'), 'true');
  assert.equal(heading('Imports').getAttribute('aria-expanded'), 'false');
  assert.deepEqual(lit(), ['name']);
  await act(async () => root.unmount());
});

test('a chip on a project data file the page does not import opens its group and file', async () => {
  const root = await mount({ current: 'NAV' });
  assert.equal(heading(PROJECT).getAttribute('aria-expanded'), 'true');
  assert.equal(heading('consts.ts').getAttribute('aria-expanded'), 'true');
  assert.equal(heading('sitemap.settings.json').getAttribute('aria-expanded'), 'false');
  assert.deepEqual(lit(), ['NAV']);
  await act(async () => root.unmount());
});

test('a search keeps the part each result lives in, and clearing it restores the folds', async () => {
  const root = await mount({ current: undefined });
  await search('inline');
  assert.deepEqual(rowPaths(), ['inline1', 'inline2'], 'folded Imports are still searched');
  const context = [...document.querySelectorAll('.dp-subsection')].map((node) => node.textContent);
  assert.deepEqual(context, ['index.astro frontmatter › Imports'], 'one breadcrumb for the run of results in that part');
  await search('acme');
  assert.deepEqual(
    [...document.querySelectorAll('.dp-subsection')].map((node) => node.textContent),
    ['index.astro frontmatter › Imported files'],
  );
  await search('weekly');
  assert.deepEqual(
    [...document.querySelectorAll('.dp-subsection')].map((node) => node.textContent),
    [`${PROJECT} › sitemap.settings.json`],
    'a result in a project data file names the group and the file',
  );
  await search('species');
  assert.deepEqual([...document.querySelectorAll('.dp-subsection')], [], 'a variable of the frontmatter itself needs no breadcrumb');
  await search('');
  assert.equal(heading('Imports').getAttribute('aria-expanded'), 'false');
  assert.equal(heading(PROJECT).getAttribute('aria-expanded'), 'false');
  await act(async () => root.unmount());
});

test('the Source picker folds nothing, and a part with no rows draws no heading', async () => {
  const noImports = pickerTree({ frontmatter: "const title = 'Home';", imports: [] });
  const root = await mount({ current: undefined, sources: 'open' }, noImports);
  assert.deepEqual(headingTexts(), ['index.astro frontmatter']);
  await act(async () => root.unmount());
  const open = await mount({ current: undefined, sources: 'open' });
  assert.equal(heading(PROJECT).querySelector('.dp-twist') ?? undefined, undefined, 'the project data group is open');
  assert.equal(heading('consts.ts').querySelector('.dp-twist') ?? undefined, undefined);
  assert.ok(rowKeys().includes('NAV'));
  await act(async () => open.unmount());
});

test('a component nests the same parts under its frontmatter; a page without frontmatter shows no parts', async () => {
  const component = { file: 'src/components/Hero.astro', page: PAGE };
  const tree = pickerTree({
    ...CONTEXT,
    frontmatter: `const { heading = 'Hi' } = Astro.props;\n${FRONTMATTER}`,
    propsSchema: [{ name: 'heading', type: 'string', optional: true, default: 'Hi' }],
  });
  const root = await mount({ current: 'inline1', origin: component }, tree);
  // The component's own group, a quiet "Frontmatter", then the parts under it.
  assert.deepEqual(headingTexts().slice(0, 3), ['Hero', 'Imports', 'Imported files']);
  assert.ok([...document.querySelectorAll('.dp-subsection')].some((node) => node.textContent === 'Frontmatter'));
  await act(async () => root.unmount());
  const bare = pickerTree({ propsSchema: [{ name: 'heading', type: 'string' }], propsSample: { heading: 'Hi' } });
  const plain = await mount({ current: undefined }, bare);
  assert.deepEqual(
    sections().map((element) => element.classList.contains('nested')),
    sections().map(() => false),
    'no nested part without frontmatter',
  );
  await act(async () => plain.unmount());
});

test('slots: a root sits in its group, and in a part when it has one', () => {
  assert.deepEqual(parts.slotOf({ path: 'title', section: 'frontmatter' }), { group: 'frontmatter', part: undefined, partKind: undefined });
  assert.deepEqual(parts.slotOf({ path: 'inline1', section: 'frontmatter', part: IMPORTS_PART }), {
    group: 'frontmatter',
    part: 'frontmatter#imports',
    partKind: 'imports',
  });
  assert.equal(parts.slotOf({ path: 'NAV', section: 'data-file:src/consts.ts' }).group, parts.PROJECT_FILES_GROUP);
  assert.equal(parts.slotOf({ path: 'NAV', section: 'data-file:src/consts.ts' }).partKind, 'file');
  assert.equal(parts.slotOf({ path: 'stats', section: 'collections' }).part, undefined);
  // A part name on a root outside the frontmatter group means nothing there.
  assert.equal(parts.slotOf({ path: 'x', section: 'props', part: IMPORTS_PART }).part, undefined);
  assert.equal(parts.slotOf({ path: 'x', section: 'frontmatter', part: 'whatever' }).part, undefined);
});

test('ordering is stable, touches only the frontmatter run, and keeps every root', () => {
  const tree = [
    { path: 'p', section: 'props' },
    { path: 'a', section: 'frontmatter' },
    { path: 'f1', section: 'frontmatter', part: IMPORTED_FILES_PART },
    { path: 'i1', section: 'frontmatter', part: IMPORTS_PART },
    { path: 'b', section: 'frontmatter' },
    { path: 'i2', section: 'frontmatter', part: IMPORTS_PART },
    { path: 'c', section: 'collections' },
    { path: 'z', section: 'frontmatter', part: IMPORTED_FILES_PART },
  ];
  assert.deepEqual(
    parts.orderFrontmatterParts(tree).map((node) => node.path),
    ['p', 'a', 'b', 'i1', 'i2', 'f1', 'c', 'z'],
  );
  assert.deepEqual(parts.orderFrontmatterParts([]), []);
  assert.deepEqual(parts.orderFrontmatterParts(tree.slice(0, 1)), tree.slice(0, 1));
});

test('fold keys: the frontmatter never folds, its parts always do, project data folds only where the picker folds', () => {
  const own = { path: 'a', section: 'frontmatter' };
  const imports = { path: 'i', section: 'frontmatter', part: IMPORTS_PART };
  const file = { path: 'n', section: 'data-file:src/consts.ts' };
  const collection = { path: 'c', section: 'collections' };
  assert.deepEqual(parts.foldKeysOf(own, 'folded'), { group: undefined, part: undefined });
  assert.deepEqual(parts.foldKeysOf(imports, 'folded'), { group: undefined, part: 'frontmatter#imports' });
  assert.deepEqual(parts.foldKeysOf(imports, 'open'), { group: undefined, part: 'frontmatter#imports' });
  assert.deepEqual(parts.foldKeysOf(file, 'folded'), { group: parts.PROJECT_FILES_GROUP, part: 'data-file:src/consts.ts' });
  assert.deepEqual(parts.foldKeysOf(file, 'open'), { group: undefined, part: undefined });
  assert.deepEqual(parts.foldKeysOf(collection, 'folded'), { group: 'collections', part: undefined });
  assert.deepEqual(parts.foldKeysOf(collection, 'open'), { group: undefined, part: undefined });
});

test('counts and start-open keys', () => {
  const tree = [
    { path: 'a', section: 'frontmatter' },
    { path: 'i', section: 'frontmatter', part: IMPORTS_PART },
    { path: 'j', section: 'frontmatter', part: IMPORTS_PART },
    { path: 'n', section: 'data-file:src/consts.ts' },
    { path: 'm', section: 'data-file:src/other.json' },
  ];
  assert.equal(parts.rootCountOf(tree, 'frontmatter#imports'), 2);
  assert.equal(parts.rootCountOf(tree, parts.PROJECT_FILES_GROUP), 2);
  assert.equal(parts.rootCountOf(tree, 'data-file:src/consts.ts'), 1);
  assert.equal(parts.rootCountOf(tree, 'nothing'), 0);
  assert.deepEqual(parts.startOpenKeys(tree), [], 'no imported files, nothing to open');
  assert.deepEqual(parts.startOpenKeys([...tree, { path: 'f', section: 'frontmatter', part: IMPORTED_FILES_PART }]), ['frontmatter#imported-files']);
  assert.equal(parts.partHeading({ path: 'i', section: 'frontmatter', part: IMPORTS_PART }), 'Imports');
  assert.equal(parts.partHeading({ path: 'f', section: 'frontmatter', part: IMPORTED_FILES_PART }), 'Imported files');
  assert.equal(parts.partHeading({ path: 'a', section: 'frontmatter' }), undefined);
  assert.equal(parts.partHeading({ path: 'n', section: 'data-file:src/consts.ts' }), 'consts.ts');
  assert.throws(() => parts.frontmatterPartKey('whatever'), /part of the frontmatter/);
});
