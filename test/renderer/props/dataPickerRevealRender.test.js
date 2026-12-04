// Goal: the data picker, opened from a chip, opens ON what the chip reads. Its tree is expanded down
// to the row, a list of entries shows the page that holds it, the row is lit with the selected fill,
// it is scrolled into the middle of the list, and Enter in the search keeps that binding. A chip that
// computes its value (a ternary, a call) opens the picker with nothing lit and no error row. The
// file's image imports are a folded "Imports" group that opens when it holds the chip's target. Every
// row, at every depth, leads with its kind's icon from the chip table: quotes for text, brackets for a
// list, braces for an object, a switch for true/false. A large frontmatter still opens quickly.
// Method: the real DataPicker and pickerTree, bundled with esbuild and rendered into jsdom with React.
// The fixture is the owner's page: a `services` collection sampled as six entries, a list of words, a
// true/false, a date, a null, a link, and an image import. jsdom has no layout, so the list and its
// rows are given boxes (28px rows in a 112px list) to check the centring scroll. The perf check builds
// a frontmatter of 1500 sampled values and times opening the picker on the last one.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { measureSpeedFactor } = require('../../helpers/rendererModule')('test/helpers/scaleFixtures.ts');

const directory = repoPath('node_modules/.stacki-test/data-picker-reveal');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'data-picker-reveal.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as DataPicker, revealScrollTop } from './src/features/props/DataPicker';",
      "export { pickerTree } from './src/features/props/pickerImports';",
      "export { chipIconMarkup } from './src/ui/chipKind/chipIcons';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent']) {
  global[name] = dom.window[name];
}
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const modules = require(output);

// Layout jsdom lacks: a 340px list of 28px rows, each placed by its position, less the list's scroll.
const ROW_PX = 28;
// Short enough that a row a few levels down starts below the fold.
const LIST_PX = 112;
dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
  const list = this.closest('.dp-list');
  if (this.classList.contains('dp-list')) {
    return { top: 0, bottom: LIST_PX, height: LIST_PX, left: 0, right: 320, width: 320 };
  }
  if (list !== null && this.classList.contains('dp-row')) {
    const index = [...list.querySelectorAll('.dp-row, .dp-section, .dp-subsection')].indexOf(this);
    const top = index * ROW_PX - list.scrollTop;
    return { top, bottom: top + ROW_PX, height: ROW_PX, left: 0, right: 320, width: 320 };
  }
  return { top: 0, bottom: 0, height: 0, left: 0, right: 0, width: 0 };
};
Object.defineProperty(dom.window.HTMLElement.prototype, 'scrollHeight', {
  configurable: true,
  get() {
    return this.classList.contains('dp-list') ? this.querySelectorAll('.dp-row, .dp-section, .dp-subsection').length * ROW_PX : 0;
  },
});
Object.defineProperty(dom.window.HTMLElement.prototype, 'clientHeight', {
  configurable: true,
  get() {
    return this.classList.contains('dp-list') ? LIST_PX : 0;
  },
});

const service = (index) => ({
  id: `service-${index}`,
  collection: 'services',
  body: 'Body text',
  data: {
    title: `Service ${index}`,
    order: index,
    featured: index % 2 === 0,
    tags: ['a', 'b'],
    link: 'https://example.com/services',
    // A JSON null, as the dev server samples an unset field.
    note: JSON.parse('null'),
  },
});
const FRONTMATTER = [
  'import inline1 from "@/assets/images/home/inline-1.webp";',
  'import HeroHome from "@/components/HeroHome.astro";',
  "const services = await getCollection('services');",
  'const species = ["Oak", "Pine", "Elm", "Ash", "Fir"];',
  'const open = true;',
].join('\n');
const CONTEXT = {
  frontmatter: FRONTMATTER,
  imports: [
    { name: 'inline1', path: '@/assets/images/home/inline-1.webp' },
    { name: 'HeroHome', path: '@/components/HeroHome.astro' },
  ],
  valueSamples: { services: [0, 1, 2, 3, 4, 5].map(service) },
};
const ORIGIN = { file: 'src/pages/index.astro', page: undefined };

async function open(current, context = CONTEXT) {
  const picks = [];
  const container = document.getElementById('root');
  const root = createRoot(container);
  const tree = modules.pickerTree(context);
  await act(async () =>
    root.render(
      React.createElement(modules.DataPicker, {
        tree,
        current,
        origin: ORIGIN,
        onPick: (pathPicked, need) => picks.push([pathPicked, need]),
        onWrite() {},
      }),
    ),
  );
  return { container, root, picks };
}

const keyOf = (row) => row.querySelector('.dp-key').textContent;
const selected = (container) => [...container.querySelectorAll('.dp-row.selected')];
const centralName = (markup) => /data-central-icon="([^"]+)"/.exec(markup)?.[1];

test('opened from services?.[3].data.title: the tree opens to it on page 4/6, lit, centred, and Enter keeps it', async () => {
  const { container, root, picks } = await open('services?.[3].data.title');
  const lit = selected(container);
  assert.equal(lit.length, 1, 'one row is lit');
  assert.equal(keyOf(lit[0]), 'title');
  assert.equal(lit[0].getAttribute('aria-selected'), 'true');
  const keys = [...container.querySelectorAll('.dp-row')].map(keyOf);
  for (const ancestor of ['services', 'data']) {
    assert.ok(keys.includes(ancestor), `${ancestor} is open on the way`);
  }
  // The pager chooses the item; its fields sit right under the list, with no row for the item itself.
  assert.ok(!keys.includes('3'), 'no row for the item between the list and its fields');
  assert.ok(!keys.includes('0'), 'the list shows the page holding the item, not the first');
  assert.equal(container.querySelector('.dp-item-count').textContent, '4/6');
  // Scrolled so the row sits in the middle of the list.
  const list = container.querySelector('.dp-list');
  const box = lit[0].getBoundingClientRect();
  assert.ok(list.scrollTop > 0, 'the list scrolled');
  assert.ok(Math.abs(box.top + ROW_PX / 2 - LIST_PX / 2) <= ROW_PX, `the row is centred (top ${box.top})`);
  // The search keeps the keyboard; Enter there picks the lit row, which it names as its active option.
  const search = container.querySelector('.dp-search input');
  assert.equal(search.getAttribute('aria-activedescendant'), lit[0].id);
  await act(async () => search.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  assert.deepEqual(picks, [['services[3].data.title', undefined]]);
  // A scroll by hand is never undone by a later render.
  list.scrollTop = 0;
  await act(async () =>
    root.render(
      React.createElement(modules.DataPicker, { tree: modules.pickerTree(CONTEXT), current: 'services?.[3].data.title', origin: ORIGIN, onPick() {} }),
    ),
  );
  assert.equal(list.scrollTop, 0);
  await act(async () => root.unmount());
});

test('opened from the inline1 chip: the Imports part opens inside the frontmatter group and its image row is lit', async () => {
  const { container, root, picks } = await open('inline1');
  const headings = [...container.querySelectorAll('.dp-section-heading')].map((node) => node.textContent);
  assert.deepEqual(headings, ['index.astro frontmatter', 'Imports']);
  const lit = selected(container);
  assert.equal(lit.length, 1);
  assert.equal(keyOf(lit[0]), 'inline1');
  assert.ok(!lit[0].classList.contains('missing'), 'it is a real row, not "not in scope"');
  assert.equal(lit[0].querySelector('.dp-val').textContent, 'inline-1.webp');
  assert.equal(lit[0].querySelector('.dp-kind-icon').getAttribute('data-chip-kind'), 'image');
  assert.ok(![...container.querySelectorAll('.dp-key')].some((key) => key.textContent === 'HeroHome'), 'components are not listed');
  await act(async () => lit[0].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  assert.deepEqual(picks, [['inline1', undefined]], 'picking it binds the image');
  await act(async () => root.unmount());
});

test('opened on anything else, the Imports part stays folded under the frontmatter heading', async () => {
  const { container, root } = await open('species');
  assert.equal(keyOf(selected(container)[0]), 'species');
  const imports = [...container.querySelectorAll('.dp-section')].find((node) => node.querySelector('.dp-section-heading')?.textContent === 'Imports');
  assert.equal(imports.getAttribute('aria-expanded'), 'false');
  assert.ok(![...container.querySelectorAll('.dp-key')].some((key) => key.textContent === 'inline1'));
  await act(async () => imports.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  assert.ok(
    [...container.querySelectorAll('.dp-key')].some((key) => key.textContent === 'inline1'),
    'it opens on a click',
  );
  await act(async () => root.unmount());
});

test('a computed chip opens the picker with nothing lit and no error row', async () => {
  for (const current of ['open ? species : services', 'format(title)', 'species.length + 1']) {
    const { container, root, picks } = await open(current);
    assert.equal(selected(container).length, 0, current);
    assert.equal(container.querySelectorAll('.dp-row.missing').length, 0, `${current}: no "not in scope" row`);
    const search = container.querySelector('.dp-search input');
    assert.ok(search.getAttribute('aria-activedescendant') === null, 'the search names no active row');
    await act(async () => search.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    assert.deepEqual(picks, [], 'Enter picks nothing');
    await act(async () => root.unmount());
  }
});

test('a path the data does not hold is still shown where it belongs, lit', async () => {
  const { container, root } = await open('services[3].data.subtitle');
  const lit = selected(container);
  assert.equal(lit.length, 1);
  assert.ok(lit[0].classList.contains('missing'));
  await act(async () => root.unmount());
});

test('every row at every depth leads with its kind icon from the chip table', async () => {
  const { container, root } = await open('services[0].data.note');
  const icons = new Map(
    [...container.querySelectorAll('.dp-row')].map((row) => {
      const icon = row.querySelector('.dp-kind-icon');
      return [keyOf(row), icon === null ? undefined : [icon.getAttribute('data-chip-kind'), icon.querySelector('svg').getAttribute('data-central-icon')]];
    }),
  );
  const expected = {
    services: 'list',
    id: 'text',
    body: 'text',
    collection: 'text',
    data: 'object',
    title: 'text',
    order: 'number',
    featured: 'boolean',
    tags: 'list',
    link: 'link',
    note: 'empty',
    species: 'list',
    open: 'boolean',
  };
  for (const [key, kind] of Object.entries(expected)) {
    const found = icons.get(String(key));
    assert.ok(found !== undefined, `${key} has an icon`);
    assert.equal(found[0], kind, key);
    assert.equal(found[1], centralName(modules.chipIconMarkup(kind)), `${key} draws the chip table's icon`);
  }
  assert.equal(icons.get('id')[1], 'open-quote-2', 'text is the quotation marks');
  assert.equal(icons.get('tags')[1], 'brackets-1', 'a list is square brackets');
  assert.equal(icons.get('data')[1], 'braces', 'an object stays braces');
  await act(async () => root.unmount());
});

test('revealScrollTop centres a row out of view, keeps one in view, and stays in range', () => {
  const box = (top, height) => ({ getBoundingClientRect: () => ({ top, bottom: top + height, height }) });
  const list = (scrollTop) => ({ ...box(0, 340), scrollTop, scrollHeight: 2000, clientHeight: 340 });
  assert.equal(modules.revealScrollTop(list(0), box(100, 28)), 0, 'already in view');
  assert.equal(modules.revealScrollTop(list(0), box(1000, 28)), 1000 - 156);
  assert.equal(modules.revealScrollTop(list(0), box(1950, 28)), 2000 - 340, 'never past the end');
  assert.equal(modules.revealScrollTop(list(500), box(-480, 28)), 0, 'never above the top');
});

test('a large frontmatter opens on its last value quickly', async () => {
  const COUNT = 1500;
  const lines = [];
  const valueSamples = {};
  for (let index = 0; index < COUNT; index++) {
    lines.push(`const value${index} = await getCollection('c${index}');`);
    valueSamples[`value${index}`] = { title: `Title ${index}`, items: [1, 2, 3], nested: { a: true, b: 'x' } };
  }
  const imports = Array.from({ length: 400 }, (_, index) => ({ name: `image${index}`, path: `./image${index}.png` }));
  const context = { frontmatter: lines.join('\n'), imports, valueSamples };
  const started = performance.now();
  const { container, root } = await open(`value${COUNT - 1}.nested.b`, context);
  const elapsedMs = performance.now() - started;
  assert.equal(keyOf(selected(container)[0]), 'b');
  // Generous: 4 s on the reference machine, scaled by how much slower this runner measured the same fixed workload in
  // this run. The point is that nothing here grows worse than linearly.
  const elapsedMsMax = 4000 * measureSpeedFactor();
  assert.ok(elapsedMs < elapsedMsMax, `opened in ${Math.round(elapsedMs)}ms (bound ${Math.round(elapsedMsMax)} ms)`);
  assert.equal([...container.querySelectorAll('.dp-section-heading')].filter((node) => node.textContent === 'Imports').length, 1);
  assert.ok(container.querySelectorAll('.dp-row').length < COUNT + 20, 'the folded imports draw no rows');
  await act(async () => root.unmount());
});
