// Goal: an Other files row for one of Astro's own modules. `{ getEntry } astro:content` read in the frontmatter counts
// those reads ("Used 2 times", never "Not used on this page"), has no docs item and no tooltip, and its menu offers
// Edit code (the frontmatter on the import's line), Rename variable (through an alias, so the import keeps its source
// name), then each collection the page queries: Open … in CMS (at the entry when the call names one) and Edit …
// source code (the entry's file, else the collection's line in the content config). Another `astro:*` import offers
// only what applies: Edit code, Rename variable, Delete. The collection reading is checked on its own, the shapes it
// must refuse included (a collection named by a variable, two ids for one collection, a missing definition).
//
// Method: the manager bundled with esbuild and rendered in jsdom against pages parsed by main's real parser, with a
// fake host that records what each opener and the writer are asked for. The pure readers are called directly.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const directory = repoPath('node_modules/.stacki-test/frontmatter-astro-modules');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'frontmatter-astro-modules.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as FrontmatterManager } from './src/features/props/frontmatter/FrontmatterManager';",
      "export { collectionQueries, collectionDefinition, contentConfigOf, entryFileIn } from './src/features/props/frontmatter/collectionQueries';",
      "export { openCollectionSource } from './src/features/props/frontmatter/astroModuleActions';",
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
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'CSS', 'FocusEvent']) {
  if (dom.window[name] !== undefined) {
    global[name] = dom.window[name];
  }
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
installPopupDOM(dom.window);
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const modules = require(output);

const PAGE = `---
import { getEntry } from "astro:content";
import { Image } from "astro:assets";
const clinicsEastAustin = await getEntry('clinics', 'east-austin');
const again = await getEntry("clinics", "east-austin");
---
<p>{clinicsEastAustin.data.name}{again.id}</p>
`;

const fileOf = (source) => {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return { source, model: parsed.model };
};

const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';

const clinics = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/data/clinics' }),
});

export const collections = { clinics };
`;

function hostOf(record) {
  return {
    file: fileOf(PAGE),
    pagePath: 'src/pages/index.astro',
    components: [],
    apply: (operation) => {
      record.push(['apply', operation]);
      return undefined;
    },
    resolve: undefined,
    readText: async (file) => (file === 'src/content.config.ts' ? CONFIG : undefined),
    findFiles: async (query) =>
      ['src/content.config.ts', 'src/data/clinics/east-austin.md', 'src/data/clinics/north.md'].filter((file) => file.includes(query)),
    thumbnailPath: undefined,
    openFile: (file, at) => record.push(['openFile', file, at]),
    openPackages: undefined,
    selectNode: undefined,
    openCode: (at) => record.push(['openCode', at]),
    openCollection: (collection, entry) => record.push(['openCollection', collection, entry]),
  };
}

async function rendered(host) {
  const container = document.getElementById('root');
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(modules.FrontmatterManager, { host, projectPath: '/project' })));
  return { container, root };
}

const rowNamed = (container, name) => [...container.querySelectorAll('.fm-row')].find((row) => row.getAttribute('aria-label') === name);

async function openMenu(row) {
  await act(async () => row.querySelector('.fm-row-menu').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  const menu = document.querySelector('.more-menu');
  assert.ok(menu, 'The menu opened');
  return menu;
}

const labelsOf = (menu) => [...menu.querySelectorAll('.more-menu-item')].map((item) => item.textContent);

async function choose(menu, label) {
  const item = [...menu.querySelectorAll('.more-menu-item')].find((candidate) => candidate.textContent === label);
  assert.ok(item, `The menu offers ${label}`);
  await act(async () => item.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

test('getEntry read in the frontmatter is counted, and its menu offers code, rename and the collection', async () => {
  const { container, root } = await rendered(hostOf([]));
  const row = rowNamed(container, '{ getEntry }');
  assert.ok(row, 'The astro:content row is listed');
  assert.equal(row.closest('.fm-row-tip') ?? undefined, undefined, 'No tooltip about Astro’s docs');
  const menu = await openMenu(row);
  assert.equal(menu.querySelector('.fm-usage-count').textContent, 'Used 2 times', 'Frontmatter reads count');
  assert.deepEqual(labelsOf(menu), ['Edit code', 'Open clinics in CMS', 'Edit clinics source code', 'Rename variable', 'Delete']);
  assert.ok(!labelsOf(menu).some((label) => /docs/i.test(label)), 'No docs item');
  await act(async () => root.unmount());
});

test('Edit code opens the frontmatter on the import; the CMS item opens the collection at its entry', async () => {
  const record = [];
  const first = await rendered(hostOf(record));
  await choose(await openMenu(rowNamed(first.container, '{ getEntry }')), 'Edit code');
  await act(async () => first.root.unmount());
  const second = await rendered(hostOf(record));
  await choose(await openMenu(rowNamed(second.container, '{ getEntry }')), 'Open clinics in CMS');
  await act(async () => second.root.unmount());
  assert.equal(record[0][0], 'openCode');
  assert.equal(record[0][1].line, 1, 'The import is the frontmatter’s first line');
  assert.deepEqual(record[1], ['openCollection', 'clinics', 'east-austin']);
});

test('Edit source code opens the entry’s file through the loader’s folder', async () => {
  const record = [];
  const { container, root } = await rendered(hostOf(record));
  await choose(await openMenu(rowNamed(container, '{ getEntry }')), 'Edit clinics source code');
  // The entry's file is found through the loader's folder before the host is asked: wait for the ask.
  await act(async () => waitFor({ what: 'the host to be asked to open the file', read: () => record.length, until: (count) => count >= 1 }));
  assert.deepEqual(record, [['openFile', 'src/data/clinics/east-austin.md', undefined]]);
  await act(async () => root.unmount());
});

test('Rename variable starts from the bare name and writes a rename of the binding', async () => {
  const record = [];
  const { container, root } = await rendered(hostOf(record));
  await choose(await openMenu(rowNamed(container, '{ getEntry }')), 'Rename variable');
  const input = container.querySelector('.fm-row-rename');
  assert.ok(input, 'The rename box opened');
  assert.equal(input.value, 'getEntry', 'It starts from the binding, not the row’s `{ getEntry }`');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'loadEntry');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  assert.deepEqual(record[0], ['apply', { kind: 'rename', from: 'getEntry', to: 'loadEntry' }]);
  await act(async () => root.unmount());
});

test('another astro: import offers only Edit code, Rename variable and Delete', async () => {
  const { container, root } = await rendered(hostOf([]));
  const menu = await openMenu(rowNamed(container, '{ Image }'));
  assert.deepEqual(labelsOf(menu), ['Edit code', 'Rename variable', 'Delete']);
  assert.equal(menu.querySelector('.fm-usage-count').textContent, 'Not used on this page');
  await act(async () => root.unmount());
});

test('without the CMS or the file openers (a reduced host), only what the host can do is offered', async () => {
  const host = { ...hostOf([]), openCollection: undefined, findFiles: undefined, readText: undefined, openFile: undefined, openCode: undefined };
  const { container, root } = await rendered(host);
  const menu = await openMenu(rowNamed(container, '{ getEntry }'));
  assert.deepEqual(labelsOf(menu), ['Rename variable', 'Delete']);
  await act(async () => root.unmount());
});

test('collection queries: literal calls are read, the rest refused', () => {
  const usagesIn = (source, name) => {
    const usages = [];
    for (let at = source.indexOf(name); at !== -1; at = source.indexOf(name, at + 1)) {
      usages.push({ name, span: { from: at, to: at + name.length }, line: 1, place: 'frontmatter', form: 'read', nodeId: undefined, excerpt: '' });
    }
    return usages;
  };
  const read = (source, imported = 'getEntry', local = imported) => modules.collectionQueries(source, imported, usagesIn(source, local));
  assert.deepEqual(read("getEntry('clinics', 'east-austin')"), [{ collection: 'clinics', entry: 'east-austin' }]);
  assert.deepEqual(read("getEntry({ collection: 'clinics', id: 'x' })"), [{ collection: 'clinics', entry: 'x' }]);
  assert.deepEqual(read("getCollection('clinics')", 'getCollection'), [{ collection: 'clinics', entry: undefined }]);
  assert.deepEqual(read("getEntry('clinics', 'a'); getEntry('clinics', 'b')"), [{ collection: 'clinics', entry: undefined }], 'Two ids: the list');
  assert.deepEqual(read("loadEntry('clinics', 'a')", 'getEntry', 'loadEntry'), [{ collection: 'clinics', entry: 'a' }], 'An alias is followed');
  assert.deepEqual(read('getEntry(name, id)'), [], 'A collection named by a variable is not guessed');
  assert.deepEqual(read("getEntry('../x', 'a')"), [], 'Not a collection name');
  assert.deepEqual(read("render('clinics')", 'render'), [], 'Not a query function');
  const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `getCollection('${name}')`).join(';');
  assert.equal(read(many, 'getCollection').length, 4, 'A row offers at most four collections');
});

test('collection definitions: the config, the line, the loader’s folder, and the entry file', () => {
  assert.equal(modules.contentConfigOf(['src/content/config.ts', 'src/content.config.ts']), 'src/content.config.ts');
  assert.equal(modules.contentConfigOf(['src/content/config.mjs']), 'src/content/config.mjs');
  assert.equal(modules.contentConfigOf(['src/pages/index.astro']), undefined);
  assert.deepEqual(modules.collectionDefinition(CONFIG, 'clinics'), { line: 4, base: 'src/data/clinics' });
  assert.deepEqual(modules.collectionDefinition("export const collections = {\n  blog: defineCollection({ type: 'content' }),\n};", 'blog'), {
    line: 2,
    base: undefined,
  });
  assert.equal(modules.collectionDefinition(CONFIG, 'missing'), undefined);
  assert.throws(() => modules.collectionDefinition(CONFIG, '../x'), /Assertion failed: A collection name is a plain name/);
  const files = ['src/data/clinics/east-austin.md', 'src/data/clinics/east-austin-old.md', 'src/data/other/east-austin.md'];
  assert.equal(modules.entryFileIn(files, 'src/data/clinics', 'east-austin'), 'src/data/clinics/east-austin.md');
  assert.equal(modules.entryFileIn(files, 'src/data/clinics', 'west'), undefined);
});

test('a collection without an entry file opens the content config on its line', async () => {
  const opened = [];
  await modules.openCollectionSource(
    {
      findFiles: async (query) => ['src/content.config.ts'].filter((file) => file.includes(query)),
      readText: async () => CONFIG,
      openFile: (file, at) => opened.push([file, at]),
    },
    { collection: 'clinics', entry: 'nowhere' },
  );
  assert.deepEqual(opened, [['src/content.config.ts', { line: 4 }]]);
});
