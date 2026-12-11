// Goal: a list of blocks says what each block is. A row of a named type (a Sanity `_type`, a Payload block) is titled
// by the schema's title, else a readable form of the name, with what it holds beneath, at every depth; a list of
// several types has one "Add item" button whose menu lists those same names, and a list of one type adds directly.
// Method: types are read the way the app reads them, from a schema's source and from a document's content, sent through
// the wire parser, and the real field is drawn in JSDOM, its rows read and its buttons pressed. No project is read.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');

const output = repoPath('node_modules/.stacki-test/remote-list-types.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: `export { RemoteField } from './src/features/cms/RemoteField';
      export { inferType } from './electron/content/sanityFields';
      export { definedTypes, sanityDocumentSchema } from './electron/content/sanitySchema';
      export { parseRemoteType } from './shared/properties/cmsRemoteSchema';`,
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'typescript'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of [
  'navigator',
  'Node',
  'Element',
  'HTMLElement',
  'HTMLInputElement',
  'MutationObserver',
  'DOMRect',
  'Window',
  'KeyboardEvent',
  'MouseEvent',
]) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = dom.window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
installPopupDOM(dom.window);
window.avb = { listAssets: async () => ({ entries: [] }), onAssetsChanged: () => () => {} };

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { RemoteField, inferType, definedTypes, sanityDocumentSchema, parseRemoteType } = require(output);

const heading = {
  _type: 'lumosHeading',
  _key: 'h',
  tag: 'h1',
  content: [{ _type: 'block', _key: 'b', style: 'normal', markDefs: [], children: [{ _type: 'span', _key: 's', text: 'Build with Lumos', marks: [] }] }],
};
const SECTIONS = [
  {
    _type: 'lumosSection',
    _key: 'a',
    theme: 'even',
    children: [heading, { _type: 'lumosButtonWrapper', _key: 'w', children: [{ _type: 'lumosButton', _key: 'u', content: 'Go' }] }],
  },
];

const context = { projectPath: '/project', connectionId: 'site', assets: new Map(), addAsset() {}, folder: '', file: undefined, depth: 0 };
const container = () => document.getElementById('root');
const click = (element) => act(async () => element.click());
const rows = () =>
  [...container().querySelectorAll('.remote-cms-list-row')].map((row) => ({
    title: (row.querySelector('.remote-cms-list-type') ?? row.querySelector('.remote-cms-list-title'))?.firstChild?.textContent,
    subtitle: row.querySelector('.remote-cms-subtitle')?.textContent,
  }));
const rowNamed = (title) => [...container().querySelectorAll('.remote-cms-list-row')].find((row) => row.textContent.startsWith(title));
const addButtons = () => [...container().querySelectorAll('.remote-cms-list-add button')];
const menuRows = () => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')];

async function withList(type, value, work) {
  const writes = [];
  function Host() {
    const [current, setCurrent] = React.useState(value);
    return React.createElement(RemoteField, {
      field: { name: 'sections', title: 'Sections', description: '', required: false, rules: [], type },
      value: current,
      context,
      onChange: (next) => {
        writes.push(next);
        setCurrent(next);
      },
    });
  }
  const root = createRoot(container());
  await act(async () => root.render(React.createElement(Host)));
  try {
    await work(writes);
  } finally {
    await act(async () => root.unmount());
  }
}

test('a block read from content is titled by its type at every depth, with its content beneath', async () => {
  await withList(parseRemoteType(inferType(SECTIONS)), SECTIONS, async () => {
    assert.deepEqual(rows(), [{ title: 'Lumos section', subtitle: 'even' }]);
    await click(rowNamed('Lumos section'));
    assert.deepEqual(rows().slice(1), [
      { title: 'Lumos heading', subtitle: 'Build with Lumos' },
      { title: 'Lumos button wrapper', subtitle: undefined },
    ]);
    await click(rowNamed('Lumos button wrapper'));
    // A one-value block is edited in its row, which still says what it is.
    assert.equal(container().querySelector('.remote-cms-list-type').textContent, 'Lumos button');
  });
});

test('several types share one Add item button, whose menu names them and adds the one picked', async () => {
  await withList(parseRemoteType(inferType(SECTIONS)), SECTIONS, async (writes) => {
    // One type adds directly.
    assert.deepEqual(
      addButtons().map((button) => button.textContent.trim()),
      ['Add lumos section'],
    );
    await click(rowNamed('Lumos section'));
    const inner = addButtons()[0];
    assert.equal(inner.textContent.trim(), 'Add item');
    assert.equal(inner.getAttribute('aria-haspopup'), 'menu');
    assert.equal(menuRows().length, 0);
    await click(inner);
    assert.deepEqual(
      menuRows().map((row) => row.textContent),
      ['Lumos heading', 'Lumos button wrapper'],
    );
    await click(menuRows()[1]);
    const added = writes.at(-1)[0].children.at(-1);
    assert.equal(added._type, 'lumosButtonWrapper');
    assert.ok(added._key);
  });
});

test('a schema title names the rows and the menu', async () => {
  const source = `
    defineType({ name: 'cta', title: 'Call to action', type: 'object', fields: [{ name: 'label', type: 'string' }, { name: 'href', type: 'string' }] })
    defineType({ name: 'page', type: 'document', fields: [{ name: 'blocks', type: 'array', of: [
      { type: 'cta' },
      { type: 'cta', name: 'promo', title: 'Promo banner' },
      { type: 'object', name: 'pullQuote', fields: [{ name: 'quote', type: 'string' }, { name: 'by', type: 'string' }] },
    ] }] })`;
  const schema = sanityDocumentSchema(new Map(definedTypes(source)), 'page');
  const type = parseRemoteType(schema.fields[0].type);
  const value = [
    { _type: 'cta', _key: '1', label: 'Start' },
    { _type: 'promo', _key: '2', label: 'Sale' },
    { _type: 'pullQuote', _key: '3', quote: 'Yes', by: 'Ada' },
  ];
  await withList(type, value, async () => {
    assert.deepEqual(
      rows().map((row) => row.title),
      ['Call to action', 'Promo banner', 'Pull quote'],
    );
    assert.equal(rows()[0].subtitle, 'Start');
    await click(addButtons()[0]);
    assert.deepEqual(
      menuRows().map((row) => row.textContent),
      ['Call to action', 'Promo banner', 'Pull quote'],
    );
  });
});

test("a type's own icon draws its rows and its menu entry; a type without one keeps the generic icon", async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4h16"/></svg>';
  const type = {
    kind: 'array',
    of: [
      { kind: 'object', name: 'hero', typeTitle: 'Hero', typeIcon: svg, fields: ['a', 'b'].map((name) => field(name)) },
      { kind: 'object', name: 'plain', typeTitle: 'Plain', fields: ['a', 'b'].map((name) => field(name)) },
    ],
  };
  await withList(
    parseRemoteType(type),
    [
      { _type: 'hero', _key: '1' },
      { _type: 'plain', _key: '2' },
    ],
    async () => {
      const drawn = (element) => element.querySelector('.schema-type-icon')?.style.maskImage;
      const marks = [...container().querySelectorAll('.remote-cms-list-mark')];
      assert.ok(drawn(marks[0])?.includes(encodeURIComponent(svg)));
      assert.equal(drawn(marks[1]), undefined);
      await click(addButtons()[0]);
      assert.deepEqual(
        menuRows().map((row) => row.querySelector('.schema-type-icon') !== null),
        [true, false],
      );
    },
  );
});

test('a group that is not a type keeps its content as the title', async () => {
  const type = { kind: 'array', of: [{ kind: 'object', name: 'links', fields: ['label', 'href'].map((name) => field(name)) }] };
  await withList(parseRemoteType(type), [{ _key: '1', label: 'Docs', href: '/docs' }], async () => {
    assert.deepEqual(rows(), [{ title: 'Docs', subtitle: undefined }]);
  });
});

function field(name) {
  return { name, title: '', description: '', required: false, rules: [], type: { kind: 'string', options: [] } };
}
