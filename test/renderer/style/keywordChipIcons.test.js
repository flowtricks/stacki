// Keyword chip icons: the glyph in front of a CSS keyword in a code editor, and the icon the Style
// panel's control draws for the same value.
//
//   node test/renderer/style/keywordChipIcons.test.js
//
// Goal: a chip reads as its value. Every keyword property's values each draw their own icon, or a
// documented shared or neutral one; the chip draws exactly the icon the panel's segment or menu row
// draws (one table, keywordIcons.tsx, for the values the panel names only in words); a value with no
// icon of its own draws the neutral glyph, never another value's; and the chip's tooltip names the
// value in plain words ("Hidden (display: none)").
// Method: the real modules are bundled with esbuild. The registry is checked from the option tables
// by rendering each option's icon to static markup and comparing the drawings within a property. Then
// the real CodeMirror extension is mounted in jsdom over a stylesheet with display none/block/flex/grid,
// pointer-events auto/none, every object-fit value, overflow: auto and outline-style: none, and the drawn chips are read for their Central icon name, their label
// and their keyboard reach (Tab stop, Enter opens). The negative space: a variable, a wide keyword and
// a keyword the panel lacks draw no keyword chip; a known keyword without an icon draws the neutral dots.

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath, stubSources } = require('../../helpers/sources.js');

const WEBFLOW_STUB = {
  'src/features/style/model/webflow.ts': () => ({
    contents: `
      export async function getProjectFontFamilies() { return []; }
      export async function getImageAssets() { return []; }
      export async function streamProjectVariables() { return []; }
    `,
    loader: 'js',
  }),
};

const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true });
require('../../helpers/popupDom').installPopupDOM(dom.window);
global.window = dom.window;
global.document = dom.window.document;
global.navigator = dom.window.navigator;
for (const name of [
  'Element',
  'HTMLElement',
  'Node',
  'Text',
  'Range',
  'MutationObserver',
  'getComputedStyle',
  'KeyboardEvent',
  'MouseEvent',
  'DOMParser',
  'Window',
  'Event',
]) {
  global[name] = dom.window[name];
}
global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });

let chips;
let React;
let renderToStaticMarkup;
before(async () => {
  const output = repoPath('node_modules/.stacki-test/keyword-chip-icons.cjs');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await build({
    stdin: {
      contents: `
        export { codeChipsExtension } from './src/features/style/codeChips/codeChipsExtension';
        export { KEYWORD_PROPERTIES, keywordChoices } from './src/features/style/codeChips/keywordOptions';
        export { DISPLAY_ICONS, OBJECT_FIT_ICONS, OUTLINE_STYLE_ICONS, OVERFLOW_ICONS, POINTER_EVENTS_ICONS, keywordIcon, keywordValueName } from './src/features/style/keywordIcons';
        export { FIT_OPTIONS } from './src/features/style/ObjectFitFields';
        export { OVERFLOW_SEGS } from './src/features/style/SizeSection';
        export { DISPLAY_VALUES } from './src/features/style/DisplayControl';
        export { eventsOptions, outlineOptions } from './src/features/style/EffectsKit';
        export { ENGLISH_TRANSLATE } from './shared/properties/i18n/englishTranslator';
        export { EditorView } from '@codemirror/view';
        export { EditorState } from '@codemirror/state';
        export { css } from '@codemirror/lang-css';
      `,
      resolveDir: ROOT,
      loader: 'ts',
    },
    outfile: output,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-dom/client', 'react-dom/server', 'react/jsx-runtime'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
    plugins: [stubSources('stub-webflow', WEBFLOW_STUB)],
  });
  chips = require(output);
  React = require('react');
  ({ renderToStaticMarkup } = require('react-dom/server'));
});

// The name a drawing is known by: its Central icon name, or the markup itself for the panel's own
// drawings (a line style, a hand-drawn cursor still waiting for a Central match).
function drawingOf(icon) {
  if (icon === undefined || icon === null) {
    return undefined;
  }
  const markup = renderToStaticMarkup(React.createElement(React.Fragment, {}, icon));
  const central = /data-central-icon="([^"]+)"/.exec(markup)?.[1];
  return central ?? markup;
}

// Values that share a drawing on purpose, each with the reason. A new collision fails the test until
// it is fixed or written down here.
const SHARED = {
  // CSS draws `cursor: auto` as the default arrow over most of a page, and the panel's cursor list
  // draws both with that arrow; Central has one plain arrow (cursor-1) and the list has no other.
  cursor: [['auto', 'default']],
};

// Values the panel names only in words, which draw the neutral glyph. Each is listed so a property
// that gains or loses an icon is a visible change. Central candidates for each are in the commit bodies
// of fix(code-chips) (66b582dc7) and the object-fit icons commit; none of them reads as its value.
const NEUTRAL = {
  'word-break': ['normal', 'break-all', 'keep-all'],
  'white-space': ['normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line', 'break-spaces'],
  'text-overflow': ['clip', 'ellipsis'],
  'overflow-wrap': ['normal', 'anywhere', 'break-word'],
  'background-clip': ['border-box', 'padding-box', 'content-box', 'text'],
  'mix-blend-mode': [
    'normal',
    'darken',
    'multiply',
    'color-burn',
    'lighten',
    'screen',
    'color-dodge',
    'overlay',
    'soft-light',
    'hard-light',
    'difference',
    'exclusion',
    'hue',
    'saturation',
    'color',
    'luminosity',
  ],
};

const sharedWith = (property, first, second) => (SHARED[property] ?? []).some((pair) => pair.includes(first) && pair.includes(second));

test('every value of every keyword property draws its own icon, or a documented shared or neutral one', () => {
  for (const property of Object.keys(chips.KEYWORD_PROPERTIES)) {
    const options = chips.KEYWORD_PROPERTIES[property].options(chips.ENGLISH_TRANSLATE);
    const drawn = options.map((option) => ({ value: option.value, drawing: drawingOf(option.icon) }));
    const neutral = drawn.filter((entry) => entry.drawing === undefined).map((entry) => entry.value);
    assert.deepEqual(neutral, NEUTRAL[property] ?? [], `${property}: the values with no icon are the listed ones`);
    const iconed = drawn.filter((entry) => entry.drawing !== undefined);
    for (const [index, entry] of iconed.entries()) {
      for (const other of iconed.slice(index + 1)) {
        if (entry.drawing === other.drawing) {
          assert.ok(sharedWith(property, entry.value, other.value), `${property}: ${entry.value} and ${other.value} draw the same icon`);
        }
      }
    }
  }
});

test('display and pointer-events draw a distinct Central icon per value, from one table', () => {
  assert.deepEqual(Object.keys(chips.DISPLAY_ICONS).sort(), [...chips.DISPLAY_VALUES].sort(), 'every display value the panel offers has its icon');
  const display = chips.DISPLAY_VALUES.map((value) => drawingOf(chips.keywordIcon('display', value)));
  assert.equal(new Set(display).size, display.length, 'no two display values share a drawing');
  assert.deepEqual(Object.fromEntries(chips.DISPLAY_VALUES.map((value, index) => [value, display[index]])), {
    block: 'sectionRows',
    flex: 'kanbanView',
    grid: 'gridBox',
    'inline-block': 'square',
    'inline-flex': 'columnsThreeWide',
    'inline-grid': 'layoutGridTwo',
    inline: 'spacer',
    none: 'eyeOff',
    contents: 'placeholder',
  });
  const events = chips.eventsOptions(chips.ENGLISH_TRANSLATE).map((option) => option.value);
  assert.deepEqual(Object.keys(chips.POINTER_EVENTS_ICONS).sort(), [...events].sort(), 'every pointer-events value has its icon');
  assert.equal(drawingOf(chips.keywordIcon('pointer-events', 'auto')), 'cursorClick');
  assert.equal(drawingOf(chips.keywordIcon('pointer-events', 'none')), 'block');
  // The negative space: a value the table lacks has no icon and no name, whatever its spelling.
  for (const value of ['table', 'inherit', 'var(--d)', 'constructor', 'toString', '']) {
    assert.equal(chips.keywordIcon('display', value), undefined, `display: ${value} has no icon`);
    assert.equal(chips.keywordValueName('display', value, chips.ENGLISH_TRANSLATE), undefined, `display: ${value} has no name`);
  }
  assert.equal(chips.keywordIcon('white-space', 'nowrap'), undefined, 'a property the table does not draw has no icon');
  assert.equal(drawingOf(chips.keywordIcon('display', ' NONE ')), 'eyeOff', 'case and spaces aside');
});

test('object-fit, overflow: auto and outline-style: none draw a distinct Central icon per value, from one table', () => {
  const fits = chips.FIT_OPTIONS.map((option) => option.value);
  assert.deepEqual(Object.keys(chips.OBJECT_FIT_ICONS).sort(), [...fits].sort(), 'every object-fit value the panel offers has its icon');
  assert.deepEqual(Object.fromEntries(fits.map((value) => [value, drawingOf(chips.keywordIcon('object-fit', value))])), {
    fill: 'arrowsShow',
    contain: 'minimize',
    cover: 'crop',
    none: 'squarePlaceholder',
    'scale-down': 'downsize',
  });
  for (const property of ['overflow', 'overflow-x', 'overflow-y']) {
    assert.equal(drawingOf(chips.keywordIcon(property, 'auto')), 'mouseScrollDown', `${property}: auto`);
    // The bar's other values keep their own icons, so the table draws only Auto.
    assert.equal(chips.keywordIcon(property, 'scroll'), undefined, `${property}: scroll is the bar's own`);
  }
  const overflow = chips.OVERFLOW_SEGS.map((seg) => drawingOf(seg.icon));
  assert.ok(
    overflow.every((drawing) => drawing !== undefined),
    'every overflow segment is an icon, Auto included',
  );
  assert.equal(new Set(overflow).size, overflow.length, 'no two overflow segments share a drawing');
  assert.equal(drawingOf(chips.keywordIcon('outline-style', 'none')), 'close');
  assert.deepEqual(chips.keywordValueName('object-fit', 'cover', chips.ENGLISH_TRANSLATE), 'Fill the box and crop');
  assert.deepEqual(chips.keywordValueName('overflow', 'auto', chips.ENGLISH_TRANSLATE), 'Scroll only when needed');
  assert.deepEqual(chips.keywordValueName('outline-style', 'none', chips.ENGLISH_TRANSLATE), 'No outline');
  // The negative space: values the table lacks stay undrawn.
  for (const [property, value] of [
    ['object-fit', 'unset'],
    ['object-fit', 'var(--fit)'],
    ['outline-style', 'solid'],
    ['overflow', 'inherit'],
  ]) {
    assert.equal(chips.keywordIcon(property, value), undefined, `${property}: ${value} has no icon of the table's`);
  }
});

test('the panel’s segments and the chip popup’s options draw the table’s icon for each value', () => {
  // The panel's object-fit list, overflow bar and outline bar carry the icon the chip draws.
  for (const option of chips.FIT_OPTIONS) {
    assert.equal(drawingOf(option.icon), drawingOf(chips.keywordIcon('object-fit', option.value)), `object-fit: ${option.value} option`);
  }
  const auto = chips.OVERFLOW_SEGS.find((seg) => seg.value === 'auto');
  assert.equal(drawingOf(auto?.icon), 'mouseScrollDown', 'overflow: the Auto segment');
  // Every overflow segment draws a Central icon, Scroll's (always shown bars) unlike Auto's (bars only when needed).
  for (const seg of chips.OVERFLOW_SEGS) {
    assert.ok(!drawingOf(seg.icon).startsWith('<'), `overflow: the ${seg.value} segment is a Central icon`);
  }
  const scroll = chips.OVERFLOW_SEGS.find((seg) => seg.value === 'scroll');
  assert.equal(drawingOf(scroll?.icon), 'arrowExpandVertical', 'overflow: the Scroll segment');
  const none = chips.outlineOptions(chips.ENGLISH_TRANSLATE).find((option) => option.value === 'none');
  assert.equal(drawingOf(none?.label), 'close', 'outline-style: the None segment');
  assert.equal(none?.ariaLabel, 'No outline', 'outline-style: None is named in words');
  // pointer-events: the panel's own segment options carry the icon the chip draws.
  for (const option of chips.eventsOptions(chips.ENGLISH_TRANSLATE)) {
    assert.equal(drawingOf(option.label), drawingOf(chips.keywordIcon('pointer-events', option.value)), `pointer-events: ${option.value} segment`);
    assert.match(option.ariaLabel, new RegExp(`\\(pointer-events: ${option.value}\\)$`), 'the segment names its value');
  }
  for (const property of ['display', 'pointer-events', 'object-fit', 'overflow', 'overflow-x', 'overflow-y', 'outline-style']) {
    const { segments, list } = chips.keywordChoices(property, chips.ENGLISH_TRANSLATE);
    for (const option of [...segments, ...list]) {
      const own = chips.keywordIcon(property, option.value);
      if (own !== undefined) {
        assert.equal(drawingOf(option.icon), drawingOf(own), `${property}: ${option.value} option`);
      }
    }
  }
});

function mount(source) {
  const opened = [];
  const handlersRef = {
    current: {
      text: () => 'stylesheet',
      variables: () => [],
      translate: () => chips.ENGLISH_TRANSLATE,
      onOpen: (request) => opened.push(request),
      onView: () => undefined,
    },
  };
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new chips.EditorView({
    parent,
    state: chips.EditorState.create({ doc: source, extensions: [chips.css(), chips.codeChipsExtension(handlersRef)] }),
  });
  return { view, opened, done: () => view.destroy() };
}

const keywordChips = (view) =>
  [...view.contentDOM.querySelectorAll('[data-code-chip="keyword"]')].map((chip) => ({
    element: chip,
    icon: chip.querySelector('[data-central-icon]')?.getAttribute('data-central-icon'),
    label: chip.getAttribute('aria-label'),
    title: chip.getAttribute('data-tooltip') ?? '',
  }));

test('the editor draws each display and pointer-events chip with its own icon and plain-words name', () => {
  const source = [
    '.a { display: none; }',
    '.b { display: block; }',
    '.c { display: flex; }',
    '.d { display: grid; }',
    '.e { pointer-events: auto; }',
    '.f { pointer-events: none; }',
  ].join('\n');
  const { view, done } = mount(source);
  const drawn = keywordChips(view);
  assert.deepEqual(
    drawn.map((chip) => chip.icon),
    ['eyeOff', 'sectionRows', 'kanbanView', 'gridBox', 'cursorClick', 'block'],
  );
  assert.deepEqual(
    drawn.map((chip) => chip.title),
    [
      'Hidden (display: none)',
      'Block on its own line (display: block)',
      'Flex layout (display: flex)',
      'Grid layout (display: grid)',
      'Clickable (pointer-events: auto)',
      'Clicks pass through (pointer-events: none)',
    ],
  );
  assert.ok(
    drawn.every((chip) => chip.label === chip.title),
    'the tooltip and the accessible name agree',
  );
  assert.equal(view.state.doc.toString(), source, 'drawing changes nothing in the document');
  done();
});

test('the editor draws object-fit, overflow: auto and outline-style: none chips with their own icon and name', () => {
  const source = [
    '.a { object-fit: fill; }',
    '.b { object-fit: contain; }',
    '.c { object-fit: cover; }',
    '.d { object-fit: none; }',
    '.e { object-fit: scale-down; }',
    '.f { overflow: auto; }',
    '.g { overflow-y: auto; }',
    '.h { outline-style: none; }',
  ].join('\n');
  const { view, done } = mount(source);
  const drawn = keywordChips(view);
  assert.deepEqual(
    drawn.map((chip) => chip.icon),
    ['arrowsShow', 'minimize', 'crop', 'squarePlaceholder', 'downsize', 'mouseScrollDown', 'mouseScrollDown', 'close'],
  );
  assert.deepEqual(
    drawn.map((chip) => chip.title),
    [
      'Stretch to fill the box (object-fit: fill)',
      'Fit inside the box (object-fit: contain)',
      'Fill the box and crop (object-fit: cover)',
      'Original size (object-fit: none)',
      'Shrink only if too big (object-fit: scale-down)',
      'Scroll only when needed (overflow: auto)',
      'Scroll only when needed (overflow-y: auto)',
      'No outline (outline-style: none)',
    ],
  );
  assert.equal(view.state.doc.toString(), source, 'drawing changes nothing in the document');
  done();
});

test('a chip is a Tab stop, and Enter or Space opens it as a press does', () => {
  const { view, opened, done } = mount('.a { display: grid; }');
  const [chip] = keywordChips(view);
  assert.ok(chip, 'the keyword is drawn as a chip');
  assert.equal(chip.element.tabIndex, 0, 'the chip takes focus from the keyboard');
  assert.equal(chip.element.getAttribute('role'), 'button');
  chip.element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(opened.length, 1, 'Enter opens the chip');
  assert.equal(opened[0].chip.property, 'display');
  chip.element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  assert.equal(opened.length, 2, 'Space opens the chip');
  chip.element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
  assert.equal(opened.length, 2, 'another key does not');
  done();
});

test('a value with no icon draws the neutral dots; a value the panel lacks draws no keyword chip', () => {
  const { view, done } = mount('.a { white-space: nowrap; mix-blend-mode: multiply; display: var(--d); position: inherit; display: table-cell; }');
  const drawn = keywordChips(view);
  assert.deepEqual(
    drawn.map((chip) => chip.icon),
    ['more', 'more'],
    'the listed keywords draw the neutral glyph, the rest no keyword chip',
  );
  assert.equal(drawn[0].title, 'No wrap (white-space: nowrap)', 'a value without a plain name is named as the panel names it');
  assert.ok(!drawn.some((chip) => chip.icon === 'listMenu'), 'never cursor: context-menu’s list glyph');
  done();
});
