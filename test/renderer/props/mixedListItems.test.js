// Goal: a list prop whose items are a mix of kinds (words and images, a
// discriminated union of blocks, items with no type of their own) says which
// kind each row holds before it is opened, lets Add item choose the kind, and
// lets the Item dialog switch an item's kind; a list of one kind keeps its
// one-click Add item. An object prop whose type names plain fields
// (`scene: { src: ImageMetadata; alt?: string }`) is its one item, a row that
// opens those fields (no Add item, no drag handle), rather than a "Set in code" box, and writes back only what was given while
// keeping keys the type does not name. List props wear the list icon; a
// required prop is marked with an asterisk.
//
// Method: the components of the fixture project test/fixtures/mixedList are
// read by the real scanner (dist parsePropSchema) and passed through the IPC
// boundary parser (parseField), then the real PropsPanel, bundled with esbuild,
// is mounted in jsdom over that schema. Its onSetProp records every write and
// re-renders with it, as the app does. Each case reads the DOM a designer sees
// and the writes the panel made, including the negative space: a list of one
// kind, a row of code, a bad object value, an unknown key.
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

const directory = repoPath('node_modules/.stacki-test/mixed-list-items');
fs.mkdirSync(directory, { recursive: true });
const entry = path.join(directory, 'entry.js');
fs.writeFileSync(entry, `export { default as PropsPanel } from ${JSON.stringify(repoPath('src/features/props/PropsPanel.tsx'))};\n`);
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
// The project's files, as main would list them: the two pictures under public/.
const ASSETS = ['paw.svg', 'cat.svg'].map((name) => ({
  rel: `public/images/${name}`,
  name,
  parent: 'public/images',
  root: 'public',
  isDir: false,
  abs: path.join(FIXTURE, 'public/images', name),
  size: 400,
}));
dom.window.avb = {
  listAssets: async () => ({ entries: ASSETS }),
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

function mount(schema, initial = {}) {
  const panel = { values: { ...initial }, writes: [], render: noop };
  panel.render = () =>
    root.render(
      React.createElement(ux.PropsPanel, {
        ...BASE,
        schema,
        projectPath: FIXTURE,
        node: { id: 'n0', kind: 'component', name: 'Card', props: panel.values, children: undefined },
        onSetProp: (name, value, immediate) => {
          panel.writes.push({ name, value, immediate });
          const next = { ...panel.values };
          if (value === undefined) {
            delete next[name];
          } else {
            next[name] = value;
          }
          panel.values = next;
          panel.render();
        },
      }),
    );
  act(panel.render);
  return panel;
}
const expr = (value) => ({ type: 'expr', value });
const field = (name) => {
  const label = [...document.querySelectorAll('.prop-label')].find((item) => item.firstChild?.textContent === name || item.textContent.startsWith(name));
  assert.ok(label, `a label for ${name}`);
  return label.closest('.props-field');
};
const rows = (name) => [...field(name).querySelectorAll('.list-field-row')];
const click = (element) =>
  act(() => {
    element.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }));
    element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  });
const menuRows = () => [...document.querySelectorAll('.menu-row')];
const menuRow = (text) => menuRows().find((row) => row.textContent.trim() === text);
const lastWrite = (panel) => panel.writes.at(-1);
function typeInto(input, text) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
const close = () => act(() => document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));

const INTRO = `[
  "We're a small group of neighborhood clinics where",
  "every pet gets a <em>proper</em> hello, every",
  { src: "/images/paw.svg", alt: "A cat's paw resting on a hand" },
  "and every owner a plain answer.",
  { src: "/images/cat.svg", alt: "" },
  greeting
]`;

test('a list of words and images: each row shows its kind, an image its picture and its alt text', async () => {
  mount(schemaOf('IntroInline'), { parts: expr(INTRO) });
  await settle();
  const all = rows('parts');
  assert.equal(all.length, 6);
  const icon = (row) => row.querySelector('.list-field-icon');
  for (const at of [0, 1, 3]) {
    assert.ok(icon(all[at]), `text row ${at} leads with an icon`);
    assert.equal(icon(all[at]).querySelector('.list-field-thumb') ?? undefined, undefined, 'a text row has no picture');
  }
  assert.ok(icon(all[2]).querySelector('.list-field-thumb'), 'an image row leads with its picture');
  assert.match(all[2].textContent, /A cat's paw resting on a hand/);
  const noAlt = all[4].querySelector('.list-field-text .list-field-blank');
  assert.ok(noAlt, 'an image without alt text says so, muted');
  assert.equal(noAlt.textContent, 'No alt text');
  assert.match(noAlt.getAttribute('data-tooltip'), /screen readers/, 'and explains it in a tooltip');
  assert.equal(all[4].querySelectorAll('p').length, 0, 'never a paragraph appended to the row');
  assert.equal(icon(all[5]) ?? undefined, undefined, 'a row of code names no kind');
});

test('Add item asks which kind, and each kind starts as itself', async () => {
  const panel = mount(schemaOf('IntroInline'), { parts: expr('["One", { src: "/images/paw.svg", alt: "Paw" }]') });
  await settle();
  const add = field('parts').querySelector('.list-field-add');
  assert.equal(add.getAttribute('aria-haspopup'), 'menu');
  click(add);
  assert.deepEqual(
    menuRows().map((row) => row.textContent.trim()),
    ['Text', 'Image'],
    'the menu names each kind in plain words',
  );
  assert.equal(document.querySelectorAll('select').length, 0, 'never a native select');
  assert.equal(panel.writes.length, 0, 'opening the menu writes nothing');
  click(menuRow('Image'));
  const editor = document.querySelector('.list-item-editor');
  assert.ok(editor, 'the Item dialog opens on the new image');
  const kinds = [...editor.querySelectorAll('.u-segmented-button')].map((button) => button.textContent.trim());
  assert.deepEqual(kinds, ['Text', 'Image'], 'with the kind switch at its top');
  const alt = [...editor.querySelectorAll('input')].find((input) => input.closest('.props-field')?.textContent.includes('alt'));
  assert.ok(alt, 'an alt text field');
  typeInto(alt, 'A new picture');
  close();
  assert.match(lastWrite(panel).value.value, /\{ src: "", alt: "A new picture" \}\]$/, 'the image is added in the file’s own style');

  click(field('parts').querySelector('.list-field-add'));
  click(menuRow('Text'));
  const text = document.querySelector('.list-item-editor');
  assert.ok(text.querySelector('.html-field'), 'a new text item opens in the rich text editor, even while empty');
  close();
});

// Owner report: `<Select options={["Designer", "Developer"]} />` opened each option in a rich text editor (a
// Paragraph menu, bold, italic). Words beside a value object are one line of words, edited by the plain text field
// that takes variable chips; only words beside images are prose.
test('words in a list of words and value objects are a plain one-line field, never rich text', async () => {
  const panel = mount(schemaOf('Select'), { options: expr('["Designer", "Developer", role]') });
  await settle();
  const all = rows('options');
  assert.equal(all.length, 3);
  click(all[0].querySelector('.list-field-text'));
  const editor = document.querySelector('.list-item-editor');
  assert.ok(editor, 'the Item dialog opens on the word');
  assert.equal(editor.querySelector('.html-field, .inline-html-field') ?? undefined, undefined, 'no rich text editor for an option');
  assert.equal(editor.querySelector('textarea') ?? undefined, undefined, 'one line, not a box of prose');
  const input = editor.querySelector('input');
  assert.ok(input, 'the plain text field');
  assert.equal(input.value, 'Designer');
  typeInto(input, 'Product designer');
  assert.equal(lastWrite(panel).value.value, '["Product designer", "Developer", role]', 'written back as words, the code item kept');
  close();
  // A new word item is plain too.
  click(field('options').querySelector('.list-field-add'));
  click(menuRow('Text'));
  const added = document.querySelector('.list-item-editor');
  assert.equal(added.querySelector('.html-field') ?? undefined, undefined, 'a new option opens as a plain field');
  close();
  // Negative space: words beside images are still prose, edited as rich text.
  mount(schemaOf('IntroInline'), { parts: expr('["One", { src: "/images/paw.svg", alt: "Paw" }]') });
  await settle();
  click(rows('parts')[0].querySelector('.list-field-text'));
  assert.ok(document.querySelector('.list-item-editor .html-field'), 'words between pictures stay rich text');
  close();
});

test('the Item dialog switches an item’s kind as one undoable step, starting it fresh', async () => {
  const panel = mount(schemaOf('IntroInline'), { parts: expr('["One", { src: "/images/paw.svg", alt: "Paw" }]') });
  await settle();
  click(rows('parts')[1].querySelector('.list-field-text'));
  const editor = document.querySelector('.list-item-editor');
  const toText = [...editor.querySelectorAll('.u-segmented-button')].find((button) => button.textContent.trim() === 'Text');
  click(toText);
  const write = lastWrite(panel);
  assert.equal(write.value.value, '["One", ""]', 'the image becomes empty words: alt text is not converted');
  assert.equal(write.immediate, true, 'its own step in the undo history');
  assert.equal(panel.writes.at(-2), undefined, 'nothing was written before the switch');
  close();
});

test('the add menu keeps the keyboard: arrows move, Enter picks', async () => {
  mount(schemaOf('IntroInline'), { parts: expr('["One"]') });
  await settle();
  click(field('parts').querySelector('.list-field-add'));
  const focused = () => document.activeElement?.textContent.trim();
  assert.equal(focused(), 'Text', 'the first kind has focus');
  act(() => document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
  assert.equal(focused(), 'Image');
  act(() => document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  assert.ok(document.querySelector('.list-item-editor'), 'Enter picks the kind and opens it');
  close();
});

test('a discriminated union: the kinds come from the tag, a new item carries its tag, and the dialog hides it', async () => {
  const panel = mount(schemaOf('Blocks'), { blocks: expr('[{ type: "text", text: "Hello" }, { type: "image", src: "/images/cat.svg" }]') });
  await settle();
  click(field('blocks').querySelector('.list-field-add'));
  assert.deepEqual(
    menuRows().map((row) => row.textContent.trim()),
    ['Text', 'Image', 'Quote'],
  );
  click(menuRow('Quote'));
  const editor = document.querySelector('.list-item-editor');
  const names = [...editor.querySelectorAll('.prop-label')].map((label) => label.textContent.replaceAll('*', '').trim());
  assert.ok(!names.includes('type'), 'the tag is the kind switch’s, not a field');
  const quote = [...editor.querySelectorAll('input, textarea')][0];
  typeInto(quote, 'Be kind');
  close();
  assert.match(lastWrite(panel).value.value, /\{ type: "quote", quote: "Be kind", author: "" \}\]$/);
  const all = rows('blocks');
  assert.ok(all[1].querySelector('.list-field-thumb'), 'the image block shows its picture');
  assert.equal(all[1].querySelector('.list-field-blank')?.textContent, 'No alt text');
});

test('items with no type of their own: the kinds are read from the items written', async () => {
  mount(schemaOf('Untyped'), { parts: expr('["Words", { src: "/images/paw.svg", alt: "Paw" }]') });
  await settle();
  click(field('parts').querySelector('.list-field-add'));
  assert.deepEqual(
    menuRows().map((row) => row.textContent.trim()),
    ['Text', 'Image'],
  );
  close();
});

test('a list of one kind keeps its one-click Add item, its rows unchanged, and its delete', async () => {
  const panel = mount(schemaOf('Scene'), { names: expr('["Ada", "Grace"]') });
  await settle();
  const add = field('names').querySelector('.list-field-add');
  assert.equal(add.getAttribute('aria-haspopup') ?? undefined, undefined);
  click(add);
  assert.equal(menuRows().length, 0, 'no menu');
  assert.ok(document.querySelector('.list-item-editor'), 'the item opens at once');
  close();
  assert.equal(rows('names')[0].querySelector('.list-field-icon') ?? undefined, undefined, 'one kind: no kind icon on the rows');
  click(rows('names')[0].querySelector('.list-field-remove'));
  assert.equal(lastWrite(panel).value.value, '["Grace"]');
});

test('list props wear the list icon; other kinds keep theirs', () => {
  mount(schemaOf('Scene'));
  const icon = (name) => field(name).querySelector('.prop-label-icon');
  assert.ok(icon('names').classList.contains('is-list'), 'a list of words');
  assert.ok(icon('heading').classList.contains('is-string'), 'words');
  assert.ok(icon('scene').classList.contains('is-code'), 'an object keeps its own icon');
  mount(schemaOf('IntroInline'));
  assert.ok(field('parts').querySelector('.prop-label-icon').classList.contains('is-list'), 'a list of a union');
});

test('a required prop is marked with an asterisk glyph that keeps its label and tooltips', () => {
  mount(schemaOf('Scene'));
  const marker = field('heading').querySelector('.prop-required');
  assert.ok(marker, 'marked');
  assert.ok(marker.classList.contains('missing'));
  assert.equal(marker.getAttribute('role'), 'img');
  assert.equal(marker.children.length, 0, 'a glyph drawn by the stylesheet, not an icon');
  const css = fs.readFileSync(repoPath('src/app/styles.css'), 'utf8');
  assert.match(css, /\.prop-required::before \{\s*content: '\*';/, 'the glyph is an asterisk');
  assert.match(css, /\.prop-required \{[^}]*color: inherit;/, 'in the label’s own colour');
  assert.match(css, /\.prop-required\.missing \{\s*color: var\(--danger-text\);/, 'red (the danger text colour) only while missing');
});

test('an object prop of plain fields is its one item: a row that opens its fields, nothing to add or drag', async () => {
  const panel = mount(schemaOf('Scene'), { scene: expr('{ src: "/images/paw.svg", extra: 1 }') });
  await settle();
  const group = field('scene').querySelector('.object-group');
  assert.ok(group, 'a group, not a "Set in code" box');
  assert.equal(field('scene').querySelector('.props-code-row') ?? undefined, undefined);
  assert.equal(rows('scene').length, 1, 'one row for the one item');
  assert.equal(group.querySelector('.list-field-add') ?? undefined, undefined, 'one item: no Add item');
  assert.equal(group.querySelector('.list-field-grip') ?? undefined, undefined, 'one item: no drag handle');
  assert.equal(rows('scene')[0].getAttribute('draggable'), 'false');
  click(rows('scene')[0].querySelector('.list-field-text'));
  const editor = document.querySelector('.list-item-editor');
  assert.ok(editor, 'a click opens the item’s fields');
  const labels = [...editor.querySelectorAll('.prop-label')].map((label) => label.textContent.replaceAll('*', '').trim());
  assert.deepEqual(labels.slice(0, 3), ['src', 'alt', 'extra'], 'every declared field, then the unknown key');
  assert.ok(editor.querySelector('.asset-field, .af-card'), 'src is the image picker');
  assert.ok(editor.querySelector('.prop-required'), 'src, declared without ?, is marked required');
  const alt = () =>
    [...document.querySelector('.list-item-editor').querySelectorAll('input')].find((input) =>
      input.closest('.props-field')?.querySelector('.prop-label')?.textContent.startsWith('alt'),
    );
  typeInto(alt(), 'A paw');
  assert.equal(lastWrite(panel).value.value, '{ src: "/images/paw.svg", extra: 1, alt: "A paw" }', 'the file’s keys keep their order; the unknown key stays');
  typeInto(alt(), '');
  assert.equal(lastWrite(panel).value.value, '{ src: "/images/paw.svg", extra: 1 }', 'an optional field emptied again is left out');
  const count = panel.writes.length;
  close();
  assert.equal(panel.writes.length, count, 'closing the item writes nothing more');
});

test('an object prop writes only the fields given, and a value it cannot read stays code', async () => {
  const panel = mount(schemaOf('Scene'));
  await settle();
  const group = field('options').querySelector('.object-group');
  assert.ok(group);
  click(rows('options')[0].querySelector('.list-field-text'));
  const title = [...document.querySelector('.list-item-editor').querySelectorAll('input')][0];
  typeInto(title, 'Hi');
  assert.equal(lastWrite(panel).value.value, '{ title: "Hi" }', 'unset optional fields are not written');
  close();
  mount(schemaOf('Scene'), { options: expr('makeOptions()') });
  assert.equal(field('options').querySelector('.object-group') ?? undefined, undefined, 'code is not drawn as fields');
});
