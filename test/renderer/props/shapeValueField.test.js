// Goal: a prop typed as structured data (`schema: Record<string, unknown> | Record<string, unknown>[] | false`)
// is filled in by hand, the way a designer thinks of it: pick a shape in words (Off, One item, List),
// then name fields and give them values, nested as deep as the data goes. What is written is a clean JS
// literal, read back into the same editor; anything that is not a literal stays code, untouched.
//
// Method: the real prop model (readPropModel → schemaFieldsOf) for each type kind (a union of shapes,
// Record<string, T>, `{ [key: string]: T }`, `object`, a list of records, a recursive JSON type), then
// the pure literal reader and printer (literalValue.ts) as a round-trip table with the negative space
// beside it (variables, calls, spreads, comments, templates with holes, methods, computed keys). Last,
// the real PropField in jsdom: the shape picker, adding a field, a nested value's kind picker, the
// JSON-LD templates, and a value that is code, each checked by the source it writes.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { readPropModel } = require('#dist/electron/parse/propModel/readPropModel.js');
const { schemaFieldsOf } = require('#dist/shared/properties/propModelSchema.js');
const { parseField } = require('#dist/shared/properties/propSchema.js');

const directory = repoPath('node_modules/.stacki-test/shape-value-field');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'shape-value-field.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as PropField } from './src/features/props/PropField';",
      "export * from './src/features/props/literalValue';",
      "export * from './src/features/props/shapeTemplates';",
      "export { parseValueShape } from './shared/properties/valueShape';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const COMPONENT = `---
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
interface Props {
  /** JSON-LD structured data for search engines (schema.org). */
  schema?: Record<string, unknown> | Record<string, unknown>[] | false;
  counts?: Record<string, number>;
  labels?: { [key: string]: string };
  extra?: object;
  rows?: Record<string, unknown>[];
  attrs?: Record<string, string>;
  data?: Json;
}
const { schema } = Astro.props;
---
<div />
`;
const by = Object.fromEntries(schemaFieldsOf(readPropModel(COMPONENT)).map((field) => [field.name, field]));

test('each type kind reaches the schema as the shape a designer builds', () => {
  assert.deepEqual(by.schema.valueType, {
    kind: 'shape',
    shape: {
      kind: 'union',
      branches: [
        { kind: 'record', value: undefined },
        { kind: 'list', item: { kind: 'record', value: undefined } },
      ],
      off: 'false',
    },
  });
  assert.equal(by.schema.typeText, 'Record<string, unknown> | Record<string, unknown>[] | false');
  assert.deepEqual(by.counts.valueType.shape, { kind: 'record', value: { kind: 'number' } });
  assert.deepEqual(by.labels.valueType.shape, { kind: 'record', value: { kind: 'text' } });
  assert.deepEqual(by.extra.valueType.shape, { kind: 'record', value: undefined });
  assert.deepEqual(by.rows.valueType.shape, { kind: 'list', item: { kind: 'record', value: undefined } });
  // A record of words is still an element's attributes.
  assert.equal(by.attrs.type, 'attrs');
  assert.equal(by.attrs.valueType, undefined);
  // A type that names itself ends where it repeats: a union whose repeat is code.
  assert.equal(by.data.valueType.shape.kind, 'union');
  // The schema boundary keeps the shape and refuses a malformed one.
  assert.deepEqual(parseField(by.schema, 'schema').valueType, by.schema.valueType);
  assert.throws(() => modules.parseValueShape({ kind: 'union', branches: [{ kind: 'text' }] }), /two shapes/);
  assert.throws(
    () => modules.parseValueShape({ kind: 'union', branches: [{ kind: 'union', branches: [{ kind: 'text' }], off: 'false' }], off: 'null' }),
    /a union is flat/,
  );
  assert.throws(() => modules.parseValueShape({ kind: 'record', value: { kind: 'weird' } }), /expected one of/);
});

test('literals round-trip: read, printed as Prettier would, and read back the same', () => {
  const cases = [
    ['{ name: "A", n: 1 }', '{\n  name: "A",\n  n: 1,\n}'],
    ["{ '@type': 'Thing', ok: true, nothing: null }", '{\n  "@type": "Thing",\n  ok: true,\n  nothing: null,\n}'],
    ['["a", \'b\', `c`]', '["a", "b", "c"]'],
    ['[{ a: -2.5 }, []]', '[\n  {\n    a: -2.5,\n  },\n  [],\n]'],
    ['{ nested: { list: [1, 2], deep: { x: "y" } } }', '{\n  nested: {\n    list: [1, 2],\n    deep: {\n      x: "y",\n    },\n  },\n}'],
    ['{}', '{}'],
    ['false', 'false'],
    ['"it\'s \\"quoted\\""', '"it\'s \\"quoted\\""'],
    ["'line\\nbreak'", '"line\\nbreak"'],
  ];
  for (const [source, printed] of cases) {
    const value = modules.parseLiteral(source);
    assert.ok(value, `${source} reads as a literal`);
    assert.equal(modules.printLiteral(value), printed, source);
    assert.deepEqual(modules.parseLiteral(printed), value, `${source} reads back the same`);
  }
});

test('anything that is not a literal is code the editor does not own', () => {
  for (const source of [
    'schemaData',
    'getSchema()',
    '{ ...base, a: 1 }',
    '{ a }',
    '{ [key]: 1 }',
    '{ a() {} }',
    '{ a: 1 } // note',
    '{ /* note */ a: 1 }',
    '`hi ${name}`',
    '[1, x]',
    '{ a: 1 } && b',
    '{ a: 1',
    '',
  ]) {
    assert.equal(modules.parseLiteral(source), undefined, source);
  }
});

test('shapes pick their branch, start blank, and lists move by gap', () => {
  const union = by.schema.valueType.shape;
  assert.equal(modules.branchOf(union, { kind: 'switch', value: false }), 'off');
  assert.equal(modules.branchOf(union, { kind: 'record', fields: [] }), 0);
  assert.equal(modules.branchOf(union, { kind: 'list', items: [] }), 1);
  assert.equal(modules.branchOf(union, { kind: 'text', value: 'x' }), undefined);
  assert.deepEqual(modules.blankOf(union), { kind: 'record', fields: [] });
  assert.deepEqual(modules.movedItem(['a', 'b', 'c'], 0, 3), ['b', 'c', 'a']);
  assert.deepEqual(modules.movedItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(modules.movedItem(['a', 'b', 'c'], 1, 1), ['a', 'b', 'c']);
  assert.equal(modules.itemLabel(modules.parseLiteral('{ "@type": "Question", name: "Hours?" }')), 'Hours?');
  assert.deepEqual(modules.templatesFor('JSON-LD for schema.org'), ['organization', 'localBusiness', 'faqPage']);
  assert.deepEqual(modules.templatesFor('Extra data.'), []);
  assert.match(modules.printLiteral(modules.templateValue('localBusiness')), /"@type": "LocalBusiness",[\s\S]*address: \{\n {4}"@type": "PostalAddress",/);
});

// The DOM half: the real PropField drawing the field and reporting what it writes.
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'PointerEvent', 'CSS']) {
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
// Loaded once the DOM globals exist: the editor's modules read `window` as they load.
const modules = require(output);
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;

async function draw(field, value) {
  const changes = [];
  // A fresh container per field: a root left on a reused one would take the input events first.
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(modules.PropField, { field, value, onChange: (next) => changes.push(next) })));
  return { container, root, changes };
}
const buttonNamed = (container, words) => [...container.querySelectorAll('button')].find((button) => button.textContent.trim() === words);
const setInput = async (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
  assert.ok(input, 'the input exists');
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
};

test('unset, a plain union is a segmented choice of shapes in words; One item writes an empty object', async () => {
  const field = { ...by.schema, doc: undefined };
  const { container, root, changes } = await draw(field, undefined);
  const words = [...container.querySelectorAll('.bool-seg button')].map((button) => button.textContent.trim());
  assert.deepEqual(words, ['Off', 'One item', 'List']);
  assert.equal(container.querySelector('.typed-value-note') ?? undefined, undefined, 'the type is not printed under the field');
  await act(async () => buttonNamed(container, 'One item').click());
  assert.deepEqual(changes.at(-1), { type: 'expr', value: '{}' });
  await act(async () => buttonNamed(container, 'Off').click());
  assert.deepEqual(changes.at(-1), { type: 'expr', value: 'false' });
  await act(async () => root.unmount());
});

test('named fields: a row per field, Add field writes a new row, and a value’s kind is changed in place', async () => {
  const field = { ...by.schema, doc: undefined };
  const value = { type: 'expr', value: '{ name: "East Austin", open: true }' };
  const { container, root, changes } = await draw(field, value);
  const keys = [...container.querySelectorAll('.shape-key')].map((input) => input.value);
  assert.deepEqual(keys, ['name', 'open']);
  await act(async () => container.querySelector('.shape-add').click());
  assert.deepEqual(changes.at(-1), { type: 'expr', value: '{\n  name: "East Austin",\n  open: true,\n  "": "",\n}' });
  await setInput(container.querySelector('.shape-row .shape-input'), 'Round Rock');
  assert.deepEqual(changes.at(-1), { type: 'expr', value: '{\n  name: "Round Rock",\n  open: true,\n}' });
  // The first row's kind picker: Text → Group builds a nested object.
  await act(async () => container.querySelector('.shape-kind .dd-trigger').click());
  const group = [...document.querySelectorAll('.dd-option')].find((row) => row.textContent.trim() === 'Group');
  assert.ok(group, 'the kind picker offers Group');
  await act(async () => group.click());
  assert.deepEqual(changes.at(-1), { type: 'expr', value: '{\n  name: {},\n  open: true,\n}' });
  await act(async () => container.querySelector('.shape-remove').click());
  assert.deepEqual(changes.at(-1), { type: 'expr', value: '{\n  open: true,\n}' });
  await act(async () => root.unmount());
});

test('a list of records: items called by their first words, collapsible, each a group of fields', async () => {
  const value = { type: 'expr', value: '[{ name: "Mon", hours: "8–6" }, { name: "Tue" }]' };
  const { container, root, changes } = await draw(by.rows, value);
  const labels = [...container.querySelectorAll('.shape-item-label')].map((label) => label.textContent);
  assert.deepEqual(labels, ['Mon', 'Tue']);
  const toggle = container.querySelector('.shape-toggle');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  await act(async () => toggle.click());
  assert.equal(container.querySelector('.shape-toggle').getAttribute('aria-expanded'), 'false');
  const addItem = buttonNamed(container, 'Add item');
  await act(async () => addItem.click());
  assert.deepEqual(changes.at(-1), { type: 'expr', value: '[\n  {\n    name: "Mon",\n    hours: "8–6",\n  },\n  {\n    name: "Tue",\n  },\n  {},\n]' });
  await act(async () => root.unmount());
});

test('JSON-LD documentation offers starter templates in the shape menu', async () => {
  const { container, root, changes } = await draw(by.schema, undefined);
  const trigger = container.querySelector('.dd-trigger');
  assert.ok(trigger, 'with templates the shapes are a menu');
  await act(async () => trigger.click());
  const rows = [...document.querySelectorAll('.dd-option')].map((row) => row.textContent.trim());
  for (const word of ['Off', 'One item', 'List', 'Organization', 'Local business', 'FAQ page']) {
    assert.ok(rows.includes(word), `${word} in ${rows.join(' | ')}`);
  }
  const local = [...document.querySelectorAll('.dd-option')].find((row) => row.textContent.trim() === 'Local business');
  await act(async () => local.click());
  assert.match(changes.at(-1).value, /^\{\n {2}"@context": "https:\/\/schema\.org",\n {2}"@type": "LocalBusiness",/);
  await act(async () => root.unmount());
});

test('a value that is code is shown as code, with Edit code and Replace with manual value', async () => {
  const { container, root, changes } = await draw(by.schema, { type: 'expr', value: 'clinicSchema' });
  assert.ok(container.querySelector('.shape-code'));
  assert.match(container.querySelector('.shape-code').textContent, /clinicSchema/);
  assert.equal(container.querySelector('.shape-key') ?? undefined, undefined, 'no rows over code');
  assert.ok(buttonNamed(container, 'Edit code'));
  await act(async () => buttonNamed(container, 'Replace with manual value').click());
  assert.deepEqual(changes.at(-1), { type: 'expr', value: '{}' });
  await act(async () => root.unmount());
});
