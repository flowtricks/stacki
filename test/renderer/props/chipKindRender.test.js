// Goal: every purple chip shows its value's kind as an icon before its text, in each field that draws
// chips, while the chip itself stays what other code relies on: the `.expr-chip` class, its `data-expr`,
// and a text that is exactly the expression. The icon is the same one the prop field's type icon and the
// data picker's row icon draw for that kind, so the three always agree.
//
// Method: the app's own components, bundled with esbuild and rendered in jsdom with React inside the
// window's chip region (ChipKindBody) with a fixture data scope: an imported image and component, text,
// a number, a true/false, a list, an object, a function and a name nothing establishes. A prop field
// (BindInput inside a bind row that expects an image), the Content field (RichContent) and a Navigator
// chip (DataChip) are checked for the kind written on each chip, the text and children left untouched,
// and the kind's spoken name. Chips added and repointed after the first frame are checked too, and the
// resting tooltip's words. Icon parity is checked by rendering the chip table, FieldTypeIcon and the data
// picker's rows and comparing the Central icon each one draws, and the stylesheet's masks are checked
// against the chip table's own markup.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { waitForSteady } = require('../../helpers/waitFor.js');

const directory = repoPath('node_modules/.stacki-test/chip-kind-render');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'chip-kind-render.cjs');
buildSync({
  stdin: {
    contents: [
      "export { ChipKindBody } from './src/ui/chipKind/ChipKinds';",
      "export { CHIP_KIND_ICONS, chipIconMarkup, chipIconStyleSheet } from './src/ui/chipKind/chipIcons';",
      "export { CHIP_KINDS } from './src/ui/chipKind/chipKindTypes';",
      "export { default as BindInput } from './src/features/props/BindInput';",
      "export { default as RichContent } from './src/features/props/RichContent';",
      "export { default as DataChip } from './src/ui/DataChip';",
      "export { FieldTypeIcon } from './src/features/props/FieldTypeIcon';",
      "export { FieldDataPicker } from './src/features/props/BindingEditors';",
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
global.ResizeObserver = dom.window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
installPopupDOM(dom.window);
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');
const modules = require(output);

// The tooltip opens after its own rest delay, a product timer: wait until a tip is drawn and the tips stop changing
// (so a second, later tip would still be seen) instead of guessing that delay. Each poll is one task boundary inside
// act, so the timer's render lands where React expects it.
const waitForTooltip = () =>
  waitForSteady({
    what: 'the tooltips to open after the rest delay and stay put',
    read: async () => {
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      return [...document.querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent);
    },
    until: (tips) => tips.length > 0,
  });

const FRONTMATTER = [
  'import inline1 from "@/assets/images/home/inline-1.webp";',
  'import HeroHome from "@/components/HeroHome.astro";',
  'const title = "Our services";',
  'const count = 6;',
  'const open = true;',
  'const species = ["Oak", "Pine", "Elm", "Ash", "Fir"];',
  'const settings = { a: 1, b: 2 };',
  'const format = (value) => String(value);',
].join('\n');
const CONTEXT = {
  frontmatter: FRONTMATTER,
  imports: [
    { name: 'inline1', path: '@/assets/images/home/inline-1.webp' },
    { name: 'HeroHome', path: '@/components/HeroHome.astro' },
  ],
};
// Each fixture variable, and the kind its chip must show.
const FIXTURES = [
  ['inline1', 'image'],
  ['HeroHome', 'component'],
  ['title', 'text'],
  ['count', 'number'],
  ['open', 'boolean'],
  ['species', 'list'],
  ['settings', 'object'],
  ['format', 'function'],
  ['mystery', 'unknown'],
];

const centralName = (markup) => /data-central-icon="([^"]+)"/.exec(markup)?.[1];

async function render(element) {
  const container = document.getElementById('root');
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(modules.ChipKindBody, { context: CONTEXT }, element)));
  return { container, root };
}

function assertChipUntouched(chip, text) {
  assert.ok(chip.classList.contains('expr-chip'));
  assert.equal(chip.textContent, text, 'the text is exactly the expression');
  assert.ok(
    [...chip.childNodes].every((node) => node.nodeType === 3),
    'the icon is no child of the chip',
  );
}

test('a prop field: each chip shows its value kind, its text unchanged', async () => {
  const parts = FIXTURES.flatMap(([name]) => [{ expr: name }, { text: ' ' }]);
  const { container, root } = await render(React.createElement('div', { className: 'bind-row' }, React.createElement(modules.BindInput, { parts })));
  const chips = [...container.querySelectorAll('.bind-input .expr-chip')];
  assert.equal(chips.length, FIXTURES.length);
  for (const [index, [name, kind]] of FIXTURES.entries()) {
    const chip = chips[index];
    assert.equal(chip.getAttribute('data-expr'), name, 'data-expr is kept');
    assert.equal(chip.getAttribute('data-value-kind'), kind, name);
    assertChipUntouched(chip, name);
  }
  assert.equal(chips[0].getAttribute('data-value-kind-label'), 'Image', 'the spoken kind');
  // Repointed in place (BindInput's replace sets data-expr and the text): the kind follows.
  await act(async () => {
    chips[8].setAttribute('data-expr', 'species');
    chips[8].textContent = 'species';
  });
  assert.equal(chips[8].getAttribute('data-value-kind'), 'list', 'a repointed chip is read again');
  // A chip added later, as a pick inserts one.
  await act(async () => {
    const added = document.createElement('span');
    added.className = 'expr-chip';
    added.setAttribute('data-expr', 'open');
    added.textContent = 'open';
    container.querySelector('.bind-input').append(added);
  });
  assert.equal(container.querySelector('.bind-input .expr-chip:last-child').getAttribute('data-value-kind'), 'boolean', 'an added chip is decorated');
  await act(async () => root.unmount());
});

test('a field that expects an image: an unknown chip falls back to the image, a known one keeps its kind', async () => {
  const parts = [{ expr: 'mystery' }, { text: ' ' }, { expr: 'title' }];
  const { container, root } = await render(
    React.createElement('div', { className: 'bind-row', 'data-chip-expect': 'image' }, React.createElement(modules.BindInput, { parts })),
  );
  const chips = [...container.querySelectorAll('.expr-chip')];
  assert.equal(chips[0].getAttribute('data-value-kind'), 'image');
  assert.equal(chips[1].getAttribute('data-value-kind'), 'text');
  await act(async () => root.unmount());
});

test('the Content field: chips keep their braced data-expr and their text', async () => {
  const nodes = [
    { kind: 'text', value: 'Hello ' },
    { kind: 'expr', value: '{title}' },
    { kind: 'text', value: ', ' },
    { kind: 'expr', value: '{species}' },
    { kind: 'text', value: ', ' },
    { kind: 'expr', value: '{inline1}' },
  ];
  const { container, root } = await render(React.createElement(modules.RichContent, { nodes, onChange() {} }));
  const chips = [...container.querySelectorAll('.rich-content .expr-chip')];
  assert.deepEqual(
    chips.map((chip) => [chip.getAttribute('data-expr'), chip.textContent, chip.getAttribute('data-value-kind')]),
    [
      ['{title}', 'title', 'text'],
      ['{species}', 'species', 'list'],
      ['{inline1}', 'inline1', 'image'],
    ],
  );
  for (const chip of chips) {
    assertChipUntouched(chip, chip.textContent);
  }
  await act(async () => root.unmount());
});

test('a Navigator chip draws the icon too, and its own tooltip leads with the kind', async () => {
  const { container, root } = await render(React.createElement(modules.DataChip, { path: 'species', valuePreview: '5 items' }));
  const chip = container.querySelector('.data-chip');
  assert.equal(chip.getAttribute('data-value-kind'), 'list');
  assert.equal(chip.textContent, 'species');
  await act(async () => chip.dispatchEvent(new dom.window.MouseEvent('mouseover', { bubbles: true })));
  await act(async () => chip.dispatchEvent(new dom.window.MouseEvent('mouseenter', { bubbles: false })));
  await waitForTooltip();
  const tips = [...document.querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent);
  assert.deepEqual(tips, ['List of 5 items · species = 5 items'], 'one tip, the chip’s own, with the kind first');
  await act(async () => root.unmount());
});

test('resting on a field chip shows the kind in designer words', async () => {
  const { container, root } = await render(React.createElement(modules.BindInput, { parts: [{ expr: 'inline1' }, { text: ' ' }, { expr: 'species' }] }));
  const [image, list] = container.querySelectorAll('.expr-chip');
  for (const [chip, words] of [
    [image, 'Image from inline-1.webp'],
    [list, 'List of 5 items'],
  ]) {
    await act(async () => chip.dispatchEvent(new dom.window.MouseEvent('mouseover', { bubbles: true })));
    await waitForTooltip();
    assert.equal(document.querySelector('[role="tooltip"]')?.textContent, words);
    await act(async () => chip.dispatchEvent(new dom.window.MouseEvent('mouseout', { bubbles: true })));
    assert.equal(document.querySelectorAll('[role="tooltip"]').length, 0, 'leaving the chip hides the tip');
  }
  await act(async () => root.unmount());
});

test('the stylesheet: one box for every chip, one mask per kind, drawn from the chip table', async () => {
  const { root } = await render(React.createElement('span'));
  const sheet = document.getElementById('stacki-chip-kind-icons');
  assert.ok(sheet, 'installed once in the head');
  assert.equal(document.querySelectorAll('#stacki-chip-kind-icons').length, 1);
  const css = sheet.textContent;
  assert.equal(css, modules.chipIconStyleSheet());
  assert.match(css, /\.expr-chip::before \{[^}]*width: 12px;[^}]*height: 12px;/, 'a fixed box, so a kind arriving later moves nothing');
  for (const kind of modules.CHIP_KINDS) {
    const rule = new RegExp(`\\.expr-chip\\[data-value-kind="${kind}"\\] \\{ --chip-kind-icon: url\\("data:image/svg\\+xml,([^"]+)"\\); \\}`).exec(css);
    assert.ok(rule, `${kind} has a rule`);
    const drawn = decodeURIComponent(rule[1]);
    assert.equal(centralName(drawn), centralName(modules.chipIconMarkup(kind)), `${kind} masks the chip table's icon`);
  }
  await act(async () => root.unmount());
});

test('parity: a kind draws the same Central icon in a chip, a prop field label and the data picker', async () => {
  // The owner's choices, pinned: text is quotation marks, a list square brackets, an object braces,
  // true/false a switch. A list and an object must never share a drawing.
  const chosen = {
    text: 'open-quote-2',
    list: 'brackets-1',
    object: 'braces',
    boolean: 'toggle',
  };
  for (const [kind, name] of Object.entries(chosen)) {
    assert.equal(centralName(modules.chipIconMarkup(kind)), name, `${kind} is ${name}`);
  }
  assert.notEqual(modules.chipIconMarkup('list'), modules.chipIconMarkup('object'));
  const fieldTypes = [
    ['string', 'text'],
    ['number', 'number'],
    ['boolean', 'boolean'],
    ['attrs', 'object'],
    ['code', 'expression'],
  ];
  for (const [type, kind] of fieldTypes) {
    const label = renderToStaticMarkup(React.createElement(modules.FieldTypeIcon, { type, name: 'x' }));
    assert.equal(centralName(label), centralName(modules.chipIconMarkup(kind)), `${type} field label`);
  }
  const container = document.getElementById('root');
  const root = createRoot(container);
  await act(async () =>
    root.render(
      React.createElement(modules.FieldDataPicker, {
        pos: { left: 0, top: 0, width: 320 },
        bindContext: {
          frontmatter: 'const { heading, size, dark, photo } = Astro.props;\nconst species = ["Oak", "Pine"];\nconst settings = { a: 1 };\n',
          propsSchema: [
            { name: 'heading', type: 'string' },
            { name: 'size', type: 'number' },
            { name: 'dark', type: 'boolean' },
            { name: 'photo', type: 'image' },
          ],
        },
        onPick() {},
        onClose() {},
      }),
    ),
  );
  const icons = [...document.querySelectorAll('.dp-kind-icon[data-chip-kind]')];
  const seen = new Set(icons.map((icon) => icon.getAttribute('data-chip-kind')));
  for (const kind of ['text', 'number', 'boolean', 'image', 'list', 'object']) {
    assert.ok(seen.has(kind), `the picker shows a ${kind} row icon`);
  }
  for (const icon of icons) {
    const kind = icon.getAttribute('data-chip-kind');
    assert.equal(icon.querySelector('svg').getAttribute('data-central-icon'), centralName(modules.chipIconMarkup(kind)), `${kind} picker row`);
  }
  await act(async () => root.unmount());
});
