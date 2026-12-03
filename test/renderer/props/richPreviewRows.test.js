// Goal: a list row whose words hold rich-text markup reads as the page shows
// it (every pet gets a *proper* hello), never as its tags; plain words, code
// and image rows read exactly as before; the full words are the row's
// tooltip as plain text; the row still opens the Item dialog; the remove
// button's name is plain words; and none of it is built from injected HTML.
//
// Method: the components of the fixture project test/fixtures/mixedList are
// read by the real scanner (dist parsePropSchema) and passed through the IPC
// boundary parser (parseField), then the real PropsPanel, bundled with
// esbuild, is mounted in jsdom over that schema, as mixedListItems.test.js
// does. Each case reads the DOM a designer sees: the elements inside the row
// label (em, strong, the break mark, the link span, code, the component
// chip), the label's tooltip and the negative space (no tag text, no
// script element, no attribute carried over from the value). A last check
// scans the preview's source and the files it is wired into for
// dangerouslySetInnerHTML and innerHTML.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { parsePropSchema } = require('#dist/electron/parse/astroParser.js');
const { parseField } = require('#dist/shared/properties/propSchema.js');

const FIXTURE = repoPath('test/fixtures/mixedList');
const schemaOf = (component) =>
  parsePropSchema(fs.readFileSync(path.join(FIXTURE, 'src/components', `${component}.astro`), 'utf8')).map((field, index) =>
    parseField(JSON.parse(JSON.stringify(field)), `${component}[${index}]`),
  );

const directory = repoPath('node_modules/.stacki-test/rich-preview-rows');
fs.mkdirSync(directory, { recursive: true });
const entry = path.join(directory, 'entry.js');
fs.writeFileSync(
  entry,
  [
    `export { default as PropsPanel } from ${JSON.stringify(repoPath('src/features/props/PropsPanel.tsx'))};`,
    `export { default as RichPreview } from ${JSON.stringify(repoPath('src/ui/richPreview/RichPreview.tsx'))};`,
  ].join('\n'),
);
const output = path.join(directory, 'bundle.cjs');
buildSync({
  entryPoints: [entry],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent']) {
  global[name] = dom.window[name];
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = dom.window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
dom.window.Range.prototype.getClientRects = () => [];
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
dom.window.avb = {
  listAssets: async () => ({ entries: [] }),
  onAssetsChanged: () => () => {},
  resolveSourcePath: async () => ({ ok: false }),
};
global.avb = dom.window.avb;
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;
const ux = require(output);
require('../../helpers/popupDom.js').installPopupDOM(dom.window);

const root = createRoot(document.getElementById('root'));
const noop = () => {};
const BASE = {
  slotOptions: [],
  takesSlotText: false,
  tagOptions: [],
  projectClasses: [],
  layouts: [],
  bindContext: {},
  allowAttrs: false,
  onSetProps: noop,
  onRenameProp: noop,
  onSetText: noop,
  onSetContent: noop,
  onSetInline: noop,
  onOpenCode: noop,
  onSetComment: noop,
};

function mount(schema, values) {
  act(() =>
    root.render(
      React.createElement(ux.PropsPanel, {
        ...BASE,
        schema,
        projectPath: FIXTURE,
        node: { id: 'n0', kind: 'component', name: 'Card', props: values, children: undefined },
        onSetProp: noop,
      }),
    ),
  );
}
const expr = (value) => ({ type: 'expr', value });
const field = (name) => {
  const label = [...document.querySelectorAll('.prop-label')].find((item) => item.firstChild?.textContent === name || item.textContent.startsWith(name));
  assert.ok(label, `a label for ${name}`);
  return label.closest('.props-field');
};
const labels = (name) => [...field(name).querySelectorAll('.list-field-row .list-field-text')];
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const INTRO = `[
  "We're a small group of neighborhood clinics where",
  "every pet gets a <em>proper</em> hello, every",
  { src: "/images/paw.svg", alt: "A cat's paw resting on a hand" },
  "<strong>Bold</strong> line<br>next <a href='https://example.com'>site</a>",
  "run <code>npm i</code> then <Greeting name='Ada' /> x<sup>2</sup>",
  "<a href='javascript:alert(1)' onclick='alert(2)'>trap</a><script>alert(3)</script><img src=x onerror='alert(4)'>",
  greeting
]`;

test('a mixed list’s text rows read their markup as formatting, keeping the text icon', async () => {
  mount(schemaOf('IntroInline'), { parts: expr(INTRO) });
  await settle();
  const all = labels('parts');
  assert.equal(all.length, 7);
  const em = all[1].querySelector('.rich-preview em');
  assert.ok(em, 'the <em> is an italic element');
  assert.equal(em.textContent, 'proper');
  assert.doesNotMatch(all[1].textContent, /<em>|<\/em>/, 'no tag shows as text');
  assert.equal(all[1].querySelector('.rich-preview').getAttribute('data-tooltip'), 'every pet gets a proper hello, every', 'the tooltip is the plain words');
  assert.ok(all[1].querySelector('.list-field-icon'), 'the text icon still leads the row');
  assert.equal(all[0].querySelector('.rich-preview') ?? undefined, undefined, 'plain words render as before');
  assert.equal(all[0].textContent.trim(), "We're a small group of neighborhood clinics where");
  assert.match(all[2].textContent, /A cat's paw resting on a hand/, 'an image row still reads as its alt text');
  assert.equal(all[6].querySelector('.rich-preview') ?? undefined, undefined, 'a row of code is never read as markup');
});

test('bold, a break, a link, code, a raised word and a component each draw as themselves', async () => {
  mount(schemaOf('IntroInline'), { parts: expr(INTRO) });
  await settle();
  const all = labels('parts');
  assert.equal(all[3].querySelector('strong')?.textContent, 'Bold');
  const breakMark = all[3].querySelector('.rich-preview-break');
  assert.ok(breakMark, 'a <br> is a small break mark');
  assert.equal(breakMark.getAttribute('aria-label'), 'Line break');
  assert.ok(breakMark.querySelector('svg'), 'drawn with the central icon');
  const link = all[3].querySelector('.rich-preview-link');
  assert.equal(link?.textContent, 'site');
  assert.equal(link.tagName, 'SPAN', 'a link is styled, never an anchor that navigates');
  assert.equal(all[3].querySelectorAll('a').length, 0);
  assert.equal(all[3].querySelector('.rich-preview').getAttribute('data-tooltip'), 'Bold line\nnext site');
  assert.equal(all[4].querySelector('code.rich-preview-code')?.textContent, 'npm i');
  assert.equal(all[4].querySelector('.rich-preview-chip')?.textContent, 'Greeting', 'a component is a chip with its name');
  assert.equal(all[4].querySelector('sup')?.textContent, '2');
});

test('nothing in the value becomes behaviour', async () => {
  mount(schemaOf('IntroInline'), { parts: expr(INTRO) });
  await settle();
  const trap = labels('parts')[5];
  assert.equal(trap.querySelectorAll('script, a, img, iframe').length, 0);
  assert.equal(trap.querySelector('.rich-preview-link') ?? undefined, undefined, 'a javascript: address is not drawn as a link');
  assert.equal(trap.querySelector('.rich-preview-image')?.getAttribute('role'), 'img', 'an image is the image icon');
  for (const element of trap.querySelectorAll('*')) {
    for (const attribute of element.getAttributeNames()) {
      assert.doesNotMatch(attribute, /^on/, `no handler attribute on <${element.tagName}>`);
    }
  }
  assert.doesNotMatch(trap.textContent, /alert/, 'script text never shows');
});

test('the row still opens the Item dialog, and the remove button names it in plain words', async () => {
  mount(schemaOf('IntroInline'), { parts: expr(INTRO) });
  await settle();
  const row = field('parts').querySelectorAll('.list-field-row')[1];
  assert.equal(row.querySelector('.list-field-remove').getAttribute('aria-label'), 'Remove every pet gets a proper hello, every');
  // A click on the italic word inside the label opens the item, as a click on plain words does.
  act(() => {
    row.querySelector('em').dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }));
    row.querySelector('em').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  });
  assert.ok(document.querySelector('.list-item-editor'), 'the Item dialog opens');
  act(() => document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
});

test('a list of one kind: markup reads as formatting, plain words are unchanged', async () => {
  mount(schemaOf('Scene'), { names: expr('["<em>Ada</em> Lovelace", "Grace Hopper", "Tom &amp; Jerry"]') });
  await settle();
  const all = labels('names');
  assert.equal(all[0].querySelector('em')?.textContent, 'Ada');
  assert.equal(all[1].querySelector('.rich-preview') ?? undefined, undefined);
  assert.equal(all[1].textContent, 'Grace Hopper');
  assert.equal(all[2].textContent, 'Tom & Jerry', 'an entity is decoded');
});

test('an object item reads its label field’s markup', async () => {
  mount(schemaOf('Blocks'), { blocks: expr('[{ type: "text", text: "Say <strong>hi</strong>" }, { type: "quote", quote: "plain", author: "A" }]') });
  await settle();
  const all = labels('blocks');
  assert.equal(all[0].querySelector('strong')?.textContent, 'hi');
});

test('the component on its own: copy is plain words', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const own = createRoot(host);
  act(() => own.render(React.createElement(ux.RichPreview, { source: 'a <em>b</em> c' })));
  const span = host.querySelector('.rich-preview');
  const selection = dom.window.getSelection();
  selection.selectAllChildren(span);
  const data = new Map();
  const event = new dom.window.Event('copy', { bubbles: true, cancelable: true });
  event.clipboardData = { setData: (type, value) => data.set(type, value) };
  act(() => span.dispatchEvent(event));
  assert.equal(data.get('text/plain'), 'a b c');
  assert.equal(data.has('text/html'), false);
  assert.equal(event.defaultPrevented, true);
  act(() => own.unmount());
  host.remove();
});

test('no injected HTML: the preview and the files it is wired into never set inner HTML', () => {
  const files = [
    ...fs.readdirSync(repoPath('src/ui/richPreview')).map((name) => `src/ui/richPreview/${name}`),
    'src/features/props/ListRowLook.tsx',
    'src/features/props/ConditionalValue.tsx',
    'src/ui/DataTree.tsx',
  ];
  for (const file of files) {
    const source = fs.readFileSync(repoPath(file), 'utf8');
    assert.doesNotMatch(source, /dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=/, file);
  }
});
