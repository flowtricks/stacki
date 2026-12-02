// Goal: a prop a component hands straight to another shows that one's control.
// With FaqSection selected on a page, its `theme`, `paddingTop` and `gap` are
// Section's choices, with Section's default as the placeholder and a tooltip
// saying where the options come from. Inside FaqSection, the Section it
// renders keeps `theme={theme}` as a chip, and the chip's menu offers
// Section's values, writing one only when it is picked; the data rows say
// what FaqSection's own `theme` takes.
//
// Method: the components of test/fixtures/forwardedProps are read the way the
// scan reads them (safeSchema, forwardedSchemas) and passed through the IPC
// boundary parser (parseField). The real PropsPanel, bundled with esbuild, is
// mounted in jsdom over those schemas; its onSetProp records every write and
// re-renders with it, as the app does. Each case reads the DOM a designer sees
// and the writes made, including the negative space: nothing is written by
// opening a menu, and a text field keeps its text control. The pure model
// behind the chip's values (boundValueModel.ts) is pinned by a table.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { safeSchema } = require('#dist/electron/properties/propDefaults.js');
const { forwardedSchemas } = require('#dist/electron/properties/scanForwarding.js');
const { parseField } = require('#dist/shared/properties/propSchema.js');

const PROJECT = repoPath('test/fixtures/forwardedProps');
const FOLDER = path.join(PROJECT, 'src/components');
const schemas = (() => {
  const links = new Map();
  const entries = fs.readdirSync(FOLDER).map((file) => {
    const filePath = path.join(FOLDER, file);
    const { forwards, schema } = safeSchema(filePath, PROJECT);
    links.set(filePath, forwards);
    return { path: filePath, name: path.basename(file, '.astro'), schema };
  });
  const typed = forwardedSchemas(PROJECT, entries, links);
  return new Map(
    entries.map((entry) => [
      entry.name,
      (typed.get(entry.path) ?? entry.schema).map((field, index) => parseField(JSON.parse(JSON.stringify(field)), `${entry.name}[${index}]`)),
    ]),
  );
})();
const FAQ_FRONTMATTER = /^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(path.join(FOLDER, 'FaqSection.astro'), 'utf8'))[1];

const directory = repoPath('node_modules/.stacki-test/forwarded-props');
fs.mkdirSync(directory, { recursive: true });
const entry = path.join(directory, 'entry.js');
fs.writeFileSync(
  entry,
  [
    `export { default as PropsPanel } from ${JSON.stringify(repoPath('src/features/props/PropsPanel.tsx'))};`,
    `export { boundValueChoices, withForwardedNote } from ${JSON.stringify(repoPath('src/features/props/boundValueModel.ts'))};`,
    `export { ENGLISH_TRANSLATE } from ${JSON.stringify(repoPath('shared/properties/i18n/englishTranslator.ts'))};`,
    '',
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
dom.window.avb = { listAssets: async () => ({ entries: [] }), onAssetsChanged: () => () => {}, resolveSourcePath: async () => ({ ok: false }) };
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
  allowAttrs: false,
  onSetProps: noop,
  onRenameProp: noop,
  onSetText: noop,
  onSetContent: noop,
  onSetInline: noop,
  onOpenCode: noop,
  onSetComment: noop,
};

function mount(component, initial = {}, bindContext = {}) {
  const panel = { values: { ...initial }, writes: [], render: noop };
  panel.render = () =>
    root.render(
      React.createElement(ux.PropsPanel, {
        ...BASE,
        schema: schemas.get(component),
        bindContext,
        projectPath: PROJECT,
        node: { id: 'n0', kind: 'component', name: component, props: panel.values, children: undefined },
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
const click = (element) =>
  act(() => {
    element.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }));
    element.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
    element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  });
const close = () => act(() => document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
const optionLabels = () => [...document.querySelectorAll('.dd-option-label')].map((label) => label.textContent.trim());

test("FaqSection's theme is Section's dropdown, with Section's default as its placeholder and a tooltip naming Section", () => {
  const panel = mount('FaqSection');
  const theme = field('theme');
  const trigger = theme.querySelector('.dd-trigger');
  assert.ok(trigger, 'a dropdown, not a text box');
  assert.equal(theme.querySelector('input[type="text"], .bind-input') ?? undefined, undefined, 'no text field');
  assert.equal(trigger.querySelector('.dd-label').textContent.trim(), 'light', "Section's default shows while unset");
  assert.equal(panel.writes.length, 0, 'the default is shown, not written');
  const tip = theme.querySelector('.prop-tip-icon');
  assert.equal(tip.getAttribute('aria-label'), 'The colour scheme of the section.\nUses the options from Section.');
  click(trigger);
  assert.deepEqual(optionLabels(), ['light', 'dark', 'brand']);
  assert.equal(panel.writes.length, 0, 'opening the menu writes nothing');
  click([...document.querySelectorAll('.dd-option')].find((option) => option.textContent.trim() === 'dark'));
  assert.deepEqual(panel.writes.at(-1), { name: 'theme', value: { type: 'string', value: 'dark' }, immediate: true });
  close();
});

test("paddingTop is Section's sizes; gap, two options with a default, is a segmented switch on its own default", () => {
  mount('FaqSection');
  const padding = field('paddingTop').querySelector('.dd-trigger');
  assert.equal(padding.querySelector('.dd-label').textContent.trim(), 'large');
  click(padding);
  assert.deepEqual(optionLabels(), ['none', 'small', 'medium', 'large']);
  close();
  const gap = [...field('gap').querySelectorAll('.bool-seg button')];
  assert.deepEqual(
    gap.map((button) => button.textContent.trim()),
    ['small', 'large'],
  );
  assert.equal(gap.find((button) => button.classList.contains('on'))?.textContent.trim(), 'large');
  assert.equal(field('heading').querySelector('.dd-trigger') ?? undefined, undefined, 'a prop passed nowhere keeps its text field');
});

test('a component whose Props is Section’s props shows every one of them with its control', () => {
  mount('SpreadSection');
  assert.ok(field('theme').querySelector('.dd-trigger'));
  assert.deepEqual(
    [...field('fullHeight').querySelectorAll('.bool-seg button')].map((button) => button.textContent.trim()),
    ['True', 'False'],
  );
});

test("inside FaqSection, Section's bound theme keeps its chip, and the chip's menu offers Section's values", () => {
  const panel = mount(
    'Section',
    { theme: expr('theme'), paddingTop: expr('paddingTop') },
    { frontmatter: FAQ_FRONTMATTER, propsSchema: schemas.get('FaqSection') },
  );
  const theme = field('theme');
  const chip = theme.querySelector('.expr-chip');
  assert.ok(chip, 'the binding stays a chip');
  assert.equal(chip.textContent, 'theme');
  click(chip);
  const values = document.querySelector('.dp-values');
  assert.ok(values, "the menu leads with the field's values");
  assert.deepEqual(
    [...values.querySelectorAll('.dp-value')].map((button) => button.textContent.trim()),
    ['light', 'dark', 'brand'],
  );
  assert.equal(values.querySelector('.prop-tip-icon').getAttribute('aria-label'), 'Writes the value you pick in place of theme.');
  // The data rows say what FaqSection's own theme takes, and where from.
  const notes = [...document.querySelectorAll('.dp-note')].map((note) => note.textContent.trim());
  assert.ok(notes.includes('From Section: light, dark, brand'), `the prop row says what it takes: ${JSON.stringify(notes)}`);
  assert.equal(panel.writes.length, 0, 'opening the menu writes nothing; the expression is never rewritten on its own');
  click([...values.querySelectorAll('.dp-value')].find((button) => button.textContent.trim() === 'dark'));
  assert.deepEqual(panel.writes.at(-1), { name: 'theme', value: { type: 'string', value: 'dark' }, immediate: true });
  assert.ok(field('theme').querySelector('.dd-trigger'), 'the field is back to its dropdown, holding the value');
  assert.ok(field('paddingTop').querySelector('.expr-chip'), 'the other binding is untouched');
});

test('the values a bound field offers, kind by kind', () => {
  const translate = ux.ENGLISH_TRANSLATE;
  const choices = (definition) => ux.boundValueChoices(definition, translate)?.map((choice) => [choice.label, choice.value.type, choice.value.value]);
  assert.deepEqual(choices({ name: 'theme', type: 'enum', options: ['light', 'dark'] }), [
    ['light', 'string', 'light'],
    ['dark', 'string', 'dark'],
  ]);
  assert.deepEqual(choices({ name: 'cols', type: 'enum', options: ['2', '3'], numeric: true }), [
    ['2', 'expr', '2'],
    ['3', 'expr', '3'],
  ]);
  assert.deepEqual(choices({ name: 'flag', type: 'enum', options: ['auto', 'true'], expressionOptions: ['true'] }), [
    ['auto', 'string', 'auto'],
    ['true', 'expr', 'true'],
  ]);
  assert.deepEqual(choices({ name: 'full', type: 'boolean' }), [
    ['True', 'expr', 'true'],
    ['False', 'expr', 'false'],
  ]);
  for (const definition of [
    undefined,
    { name: 'title', type: 'string' },
    { name: 'n', type: 'number' },
    { name: 'e', type: 'enum', options: [] },
    { name: 'c', type: 'code' },
  ]) {
    assert.equal(choices(definition), undefined, JSON.stringify(definition));
  }
  assert.equal(ux.withForwardedNote('', 'Section', translate), 'Uses the options from Section.');
  assert.equal(ux.withForwardedNote('Doc.', 'Section', translate), 'Doc.\nUses the options from Section.');
  assert.equal(ux.withForwardedNote('Doc.', undefined, translate), 'Doc.');
});
