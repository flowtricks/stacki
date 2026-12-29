// Goal: the quick insert search finds inline SVG and the project's own SVG files. `<svg>` answers "svg", "icon" and
// "vector" on the All and Elements tabs; an SVG file answers its name, its folder and the same three words, stands
// after everything else, and never appears for a query that does not name it, however many files the project has.
// Methodology: mount the real palette in jsdom with a few components and a list of SVG files, type into its search,
// switch its tabs, and read the rows it draws and what choosing one hands to `onInsert`.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
// A list draws a batch at a time while it can watch its end, as in the app; without an observer it draws every row.
global.IntersectionObserver = class {
  observe() {}
  disconnect() {}
};
const React = require('react');
const { createRoot } = require('react-dom/client');
const { Simulate } = require('react-dom/test-utils');

const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'insert-svg-search.cjs');
buildSync({
  entryPoints: [repoPath('src/features/palette/InsertSearch.tsx')],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
});
const InsertSearch = require(output).default;

const COMPONENTS = [
  { name: 'Card', folder: 'Media', path: '/components/Media/Card.astro' },
  { name: 'IconRow', folder: 'Media', path: '/components/Media/IconRow.astro' },
];

async function mount(svgFiles) {
  const container = document.getElementById('root');
  const root = createRoot(container);
  const inserted = [];
  await React.act(async () => {
    root.render(React.createElement(InsertSearch, { components: COMPONENTS, svgFiles, onInsert: (item) => inserted.push(item), onClose() {} }));
  });
  const pickTab = async (name) => {
    const tab = [...container.querySelectorAll('.insert-tab')].find((button) => button.textContent === name);
    assert.ok(tab, `the ${name} tab is offered`);
    await React.act(async () => Simulate.click(tab));
  };
  await pickTab('All results');
  return {
    inserted,
    pickTab,
    labels: () => [...container.querySelectorAll('.insert-item-label')].map((row) => row.textContent),
    notes: () => [...container.querySelectorAll('.insert-item')].map((row) => row.querySelector('.insert-item-sub')?.textContent),
    query: async (value) => {
      await React.act(async () => Simulate.change(container.querySelector('input'), { target: { value } }));
    },
    enter: async () => {
      await React.act(async () => Simulate.keyDown(container.querySelector('input'), { key: 'Enter' }));
    },
    unmount: async () => React.act(async () => root.unmount()),
  };
}

test('<svg> is found by "svg", "icon" and "vector" on the All and Elements tabs', async () => {
  const palette = await mount(undefined);
  for (const tab of ['All results', 'Elements']) {
    await palette.pickTab(tab);
    for (const words of ['svg', 'icon', 'vector']) {
      await palette.query(words);
      assert.ok(palette.labels().includes('<svg>'), `${words} on ${tab}: ${palette.labels().join(', ')}`);
    }
  }
  await palette.query('svg');
  await palette.enter();
  assert.equal(palette.inserted[0].type, 'element');
  assert.equal(palette.inserted[0].tag, 'svg');
  await palette.unmount();
});

test('an SVG file is found by its name, its folder and what it is, and hands over its path', async () => {
  const palette = await mount(['src/assets/icons/arrow-left.svg', 'src/logo.svg']);
  await palette.query('arrow');
  assert.deepEqual(palette.labels(), ['arrow-left.svg']);
  assert.deepEqual(palette.notes(), ['assets/icons'], 'the folder is the note');
  await palette.enter();
  assert.equal(palette.inserted[0].type, 'svgFile');
  assert.equal(palette.inserted[0].file, 'src/assets/icons/arrow-left.svg');
  await palette.query('svg');
  assert.deepEqual(palette.labels(), ['<svg>', 'arrow-left.svg', 'logo.svg']);
  await palette.query('icon');
  assert.deepEqual(palette.labels(), ['IconRow', '<svg>', 'arrow-left.svg', 'logo.svg'], 'components and tags first');
  await palette.pickTab('Elements');
  assert.deepEqual(palette.labels(), ['<svg>', 'arrow-left.svg', 'logo.svg']);
  await palette.pickTab('Components');
  assert.deepEqual(palette.labels(), ['IconRow'], 'the preview grid stays components');
  await palette.unmount();
});

test('a very large icon set never stands before, or among, results it does not match', async () => {
  const files = Array.from({ length: 40_000 }, (_, index) => `src/icons/set-${index % 7}/glyph-${index}.svg`);
  const palette = await mount(files);
  await palette.query('');
  assert.equal(palette.labels()[0], 'Card', 'an empty search opens on the project components');
  await palette.query('card');
  assert.deepEqual(palette.labels(), ['Card']);
  await palette.query('glyph-39999');
  assert.deepEqual(palette.labels(), ['glyph-39999.svg'], 'the last file of the set is still listed');
  await palette.unmount();
});
